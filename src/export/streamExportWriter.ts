
import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { randomBytes } from 'crypto';

export type StreamExportFormat = 'csv' | 'json';

export interface StreamExportWriter {
    onColumns(columns: string[]): Promise<void>;
    onRow(row: Record<string, any>): Promise<void>;
    finalize(): Promise<void>;
    abort(): Promise<void>;
}

type WriterLifecycle =
    | 'open'
    | 'finalizing'
    | 'finalized'
    | 'aborting'
    | 'aborted';

function createError(message: string): Error {
    return new Error(message);
}

/**
 * JSON serialization cho từng dòng.
 * BigInt được chuyển thành chuỗi để tránh JSON.stringify lỗi.
 */
function serializeJsonRow(row: Record<string, any>): string {
    const result = JSON.stringify(row, (_key, value) => {
        return typeof value === 'bigint'
            ? value.toString()
            : value;
    });

    if (result === undefined) {
        throw createError('Không thể serialize dòng dữ liệu JSON.');
    }

    return result;
}

/**
 * Chuyển giá trị thành chuỗi CSV.
 */
function valueToCsvText(value: any): string {
    if (value === null || value === undefined) {
        return '';
    }

    if (typeof value === 'bigint') {
        return value.toString();
    }

    if (value instanceof Date) {
        return Number.isNaN(value.getTime())
            ? ''
            : value.toISOString();
    }

    if (Buffer.isBuffer(value)) {
        return value.toString('base64');
    }

    if (value instanceof Uint8Array) {
        return Buffer.from(value).toString('base64');
    }

    if (typeof value === 'object') {
        return JSON.stringify(value, (_key, item) => {
            return typeof item === 'bigint'
                ? item.toString()
                : item;
        }) ?? '';
    }

    return String(value);
}

/**
 * Chống CSV Formula Injection.
 *
 * Chỉ áp dụng cho giá trị chuỗi.
 * Giá trị số âm thực sự vẫn được giữ nguyên.
 */
function protectCsvFormula(value: any, text: string): string {
    if (typeof value !== 'string') {
        return text;
    }

    const normalized = value.replace(
        /^[\s\u0000-\u001F\u007F\uFEFF]+/u,
        ''
    );

    return /^[=+\-@]/.test(normalized)
        ? `'${text}`
        : text;
}

/**
 * Escape một cell theo quy tắc CSV.
 */
function escapeCsvCell(value: any): string {
    let text = valueToCsvText(value);

    text = protectCsvFormula(value, text);

    if (/[",\r\n]/.test(text)) {
        text = `"${text.replace(/"/g, '""')}"`;
    }

    return text;
}

/**
 * Escape tên cột.
 */
function serializeCsvHeader(columns: string[]): string {
    return columns.map(col => escapeCsvCell(col)).join(',');
}

export async function createStreamExportWriter(
    targetUri: vscode.Uri,
    format: StreamExportFormat
): Promise<StreamExportWriter> {

    if (format !== 'csv' && format !== 'json') {
        throw createError('Định dạng Export không được hỗ trợ.');
    }

    // Node.js File Stream cần đường dẫn file thực.
    if (targetUri.scheme !== 'file') {
        throw createError(
            'Streaming Export hiện chỉ hỗ trợ đường dẫn file://.'
        );
    }

    const targetPath = targetUri.fsPath;
    const directory = path.dirname(targetPath);
    const baseName = path.basename(targetPath);

    // Ghi vào file tạm cùng thư mục để tránh làm mất file cũ
    // nếu truy vấn SQL hoặc Export gặp lỗi.
    const tempPath = path.join(
        directory,
        `.${baseName}.${randomBytes(8).toString('hex')}.tmp`
    );

    const stream = fs.createWriteStream(tempPath, {
        flags: 'wx',
        encoding: 'utf8'
    });

    let streamError: Error | undefined;
    let columns: string[] = [];
    let columnsReceived = false;
    let rowCount = 0;

    let lifecycle: WriterLifecycle = 'open';

    // Hàng đợi tuần tự hóa tất cả thao tác ghi.
    let operationQueue: Promise<void> = Promise.resolve();

    // Theo dõi thời điểm stream thực sự đóng.
    let streamClosed = false;

    const closePromise = new Promise<void>(resolve => {
        stream.once('close', () => {
            streamClosed = true;
            resolve();
        });
    });

    // Luôn theo dõi lỗi để tránh lỗi stream không được xử lý.
    stream.on('error', error => {
        streamError = error;
    });

    /**
     * Kiểm tra lỗi của stream.
     */
    function throwIfStreamFailed(): void {
        if (streamError) {
            throw streamError;
        }

        if (stream.destroyed) {
            throw createError('File Stream đã bị đóng.');
        }
    }

    /**
     * Ghi tuần tự từng chunk.
     *
     * Chỉ hoàn tất khi callback ghi của chunk hoàn tất.
     */
    async function writeChunk(chunk: string): Promise<void> {
        if (
            lifecycle === 'aborting' ||
            lifecycle === 'aborted' ||
            lifecycle === 'finalized'
        ) {
            throw createError('Export Writer không còn hoạt động.');
        }

        throwIfStreamFailed();

        await new Promise<void>((resolve, reject) => {
            stream.write(chunk, error => {
                if (error) {
                    reject(error);
                } else {
                    resolve();
                }
            });
        });

        throwIfStreamFailed();
    }

    /**
     * Đưa một thao tác vào hàng đợi tuần tự.
     *
     * Nếu thao tác trước thất bại, các thao tác sau không
     * tiếp tục ghi vào file đang ở trạng thái lỗi.
     */
    function enqueueOperation<T>(
        operation: () => Promise<T>
    ): Promise<T> {
        if (lifecycle !== 'open') {
            return Promise.reject(
                createError('Export Writer không ở trạng thái ghi.')
            );
        }

        const result = operationQueue.then(async () => {
            if (lifecycle !== 'open') {
                throw createError(
                    'Export Writer không còn nhận dữ liệu.'
                );
            }

            throwIfStreamFailed();

            return operation();
        });

        operationQueue = result.then(
            () => undefined
        );

        return result;
    }

    /**
     * Tiếp nhận metadata cột.
     */
    async function onColumns(
        incomingColumns: string[]
    ): Promise<void> {
        return enqueueOperation(async () => {
            if (columnsReceived) {
                throw createError(
                    'Metadata cột đã được khởi tạo.'
                );
            }

            if (!Array.isArray(incomingColumns)) {
                throw createError('Metadata cột không hợp lệ.');
            }

            columns = incomingColumns.slice();
            columnsReceived = true;

            if (format === 'csv') {
                const header = serializeCsvHeader(columns);

                await writeChunk(
                    '\uFEFF' + header + '\r\n'
                );
            } else {
                await writeChunk('[');
            }
        });
    }

    /**
     * Tiếp nhận và ghi từng dòng dữ liệu.
     */
    async function onRow(
        row: Record<string, any>
    ): Promise<void> {
        return enqueueOperation(async () => {
            if (
                !row ||
                typeof row !== 'object' ||
                Array.isArray(row)
            ) {
                throw createError(
                    'Dòng dữ liệu SQL không hợp lệ.'
                );
            }

            // Một số trường hợp provider có thể chưa gửi metadata.
            if (!columnsReceived) {
                columns = Object.keys(row);
                columnsReceived = true;

                if (format === 'csv') {
                    await writeChunk(
                        '\uFEFF' +
                        serializeCsvHeader(columns) +
                        '\r\n'
                    );
                } else {
                    await writeChunk('[');
                }
            }

            if (format === 'csv') {
                const line = columns
                    .map(col => escapeCsvCell(row[col]))
                    .join(',');

                await writeChunk(line + '\r\n');
            } else {
                const json = serializeJsonRow(row);
                const prefix = rowCount > 0 ? ',' : '';

                await writeChunk(prefix + json);
            }

            // Chỉ tăng sau khi ghi thành công.
            rowCount++;
        });
    }

    /**
     * Chờ stream kết thúc ghi và đóng file descriptor.
     */
    async function endStream(): Promise<void> {
        const finishPromise = new Promise<void>((resolve, reject) => {
            const cleanup = () => {
                stream.removeListener('finish', onFinish);
                stream.removeListener('error', onError);
                stream.removeListener('close', onClose);
            };

            const onFinish = () => {
                cleanup();
                resolve();
            };

            const onError = (error: Error) => {
                cleanup();
                reject(error);
            };

            const onClose = () => {
                if (!stream.writableFinished) {
                    cleanup();

                    reject(
                        streamError ||
                        createError(
                            'File Stream đóng trước khi ghi hoàn tất.'
                        )
                    );
                }
            };

            stream.once('finish', onFinish);
            stream.once('error', onError);
            stream.once('close', onClose);

            stream.end();
        });

        await finishPromise;

        // Chờ đóng file descriptor hoàn toàn trước khi rename.
        await closePromise;

        if (streamError) {
            throw streamError;
        }
    }

    /**
     * Kết thúc stream và chuyển file tạm thành file chính thức.
     */
    async function finalize(): Promise<void> {
        if (lifecycle === 'finalized') {
            return;
        }

        if (lifecycle === 'aborting' || lifecycle === 'aborted') {
            throw createError('Export đã bị hủy.');
        }

        if (lifecycle === 'finalizing') {
            throw createError('Export đang được kết thúc.');
        }

        // Ngăn nhận thêm onColumns/onRow.
        lifecycle = 'finalizing';

        const finalizeOperation = operationQueue.then(async () => {
            if (streamError) {
                throw streamError;
            }

            if (stream.destroyed) {
                throw createError('File Stream đã bị đóng.');
            }

            // JSON phải luôn hợp lệ, kể cả khi không có metadata
            // và không có dòng dữ liệu.
            if (format === 'json') {
                if (!columnsReceived) {
                    await writeChunk('[');
                    columnsReceived = true;
                }

                await writeChunk(']');
            } else if (!columnsReceived) {
                // CSV không có metadata: tạo file rỗng có UTF-8 BOM.
                await writeChunk('\uFEFF');
            }

            await endStream();

            // Chỉ thay thế file đích sau khi ghi hoàn tất.
            await fs.promises.rename(tempPath, targetPath);

            lifecycle = 'finalized';
        });

        operationQueue = finalizeOperation.then(
            () => undefined
        );

        return finalizeOperation;
    }

    /**
     * Hủy Export và xóa file tạm.
     *
     * Chờ cả thao tác ghi đang chạy và sự kiện close.
     */
    async function abort(): Promise<void> {
        if (
            lifecycle === 'finalized' ||
            lifecycle === 'aborted'
        ) {
            return;
        }

        if (lifecycle === 'aborting') {
            await closePromise;
            return;
        }

        lifecycle = 'aborting';

        // Yêu cầu dừng stream ngay cả khi đang có write.
        if (!stream.destroyed) {
            stream.destroy();
        }

        // Chờ thao tác ghi đang chạy kết thúc.
        try {
            await operationQueue;
        } catch {
            // Lỗi ghi đã được xử lý bởi luồng Export gọi abort.
        }

        // Chờ file descriptor đóng hoàn toàn.
        if (!streamClosed) {
            await closePromise;
        }

        try {
            await fs.promises.unlink(tempPath);
        } catch (error: any) {
            if (error.code !== 'ENOENT') {
                throw error;
            }
        }

        lifecycle = 'aborted';
    }

    return {
        onColumns,
        onRow,
        finalize,
        abort
    };
}
