
import * as vscode from 'vscode';

import {
    NamedSqlConfig,
    SqlStreamOptions,
    SqlStreamResult,
    streamFullTableData,
    streamFullCustomQueryData
} from '../sqlService';

import {
    createStreamExportWriter,
    StreamExportFormat
} from './streamExportWriter';

import { postWebviewToast } from '../commands/gridHelpers';

type StreamRunner = (
    options: SqlStreamOptions
) => Promise<SqlStreamResult>;

function isValidFormat(
    value: unknown
): value is StreamExportFormat {
    return value === 'csv' || value === 'json';
}

/**
 * Chuẩn hóa tên file.
 *
 * Loại bỏ phần mở rộng tương ứng nếu đã tồn tại
 * để tránh tạo tên dạng report.csv.csv.
 */
function getSafeBaseName(value: string): string {
    let result = value
        .trim()
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
        .replace(/[. ]+$/g, '')
        .slice(0, 120);

    result = result || 'sql-export';

    result = result.replace(/\.(csv|json)$/i, '');

    result = result.replace(/[. ]+$/g, '');

    return result || 'sql-export';
}

function getErrorMessage(error: unknown): string {
    return error instanceof Error
        ? error.message
        : String(error);
}

function isCancelled(error: unknown): boolean {
    return (
        error instanceof Error &&
        (error as Error & { code?: string }).code ===
            'EXPORT_CANCELLED'
    );
}

function createCancelledError(): Error {
    const error = new Error('Export đã bị hủy.');

    (error as Error & { code?: string }).code =
        'EXPORT_CANCELLED';

    return error;
}

/**
 * Điều phối toàn bộ quá trình Full Export.
 *
 * Luồng:
 * Save Dialog
 *   -> Progress
 *   -> Create Writer
 *   -> Stream SQL Rows
 *   -> Finalize Writer
 *   -> Success
 *
 * Khi SQL hoặc Writer thất bại:
 *   -> Abort Writer
 *   -> Cleanup temporary file
 */
async function runFullExport(
    panel: vscode.WebviewPanel,
    format: unknown,
    defaultBaseName: string,
    title: string,
    runStream: StreamRunner
): Promise<void> {

    if (!isValidFormat(format)) {
        postWebviewToast(
            panel,
            'error',
            'Định dạng Export không hợp lệ.'
        );

        return;
    }

    const baseName = getSafeBaseName(defaultBaseName);

    let saveUri: vscode.Uri | undefined;

    try {
        saveUri = await vscode.window.showSaveDialog({
            defaultUri: vscode.Uri.file(
                `${baseName}.${format}`
            ),
            filters: format === 'csv'
                ? { 'CSV Files': ['csv'] }
                : { 'JSON Files': ['json'] },
            saveLabel: 'Export'
        });
    } catch (error) {
        console.error('[Full Export] Save Dialog error:', error);

        postWebviewToast(
            panel,
            'error',
            `Không thể mở hộp thoại lưu file: ${getErrorMessage(error)}`
        );

        return;
    }

    // Người dùng đóng hoặc Cancel Save Dialog.
    if (!saveUri) {
        return;
    }

    // Writer hiện sử dụng Node.js File Stream.
    if (saveUri.scheme !== 'file') {
        postWebviewToast(
            panel,
            'error',
            'Streaming Export hiện chỉ hỗ trợ đường dẫn file://.'
        );

        return;
    }

    await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title,
            cancellable: true
        },
        async (progress, token) => {
            let writer:
                Awaited<ReturnType<typeof createStreamExportWriter>>
                | undefined;

            try {
                if (token.isCancellationRequested) {
                    throw createCancelledError();
                }

                progress.report({
                    message: 'Đang khởi tạo File Writer...'
                });

                const activeWriter =
                    await createStreamExportWriter(
                        saveUri!,
                        format
                    );

                writer = activeWriter;

                if (token.isCancellationRequested) {
                    throw createCancelledError();
                }

                let processedRows = 0;

                progress.report({
                    message: 'Đang đọc dữ liệu SQL Server...'
                });

                const result = await runStream({
                    cancellationToken: token,

                    onColumns: async columns => {
                        await activeWriter.onColumns(columns);
                    },

                    onRow: async row => {
                        await activeWriter.onRow(row);

                        processedRows++;

                        if (processedRows % 1000 === 0) {
                            progress.report({
                                message:
                                    `Đã xuất ${processedRows.toLocaleString('vi-VN')} dòng...`
                            });
                        }
                    }
                });

                // Kiểm tra Cancel sau khi SQL Streaming hoàn tất.
                if (token.isCancellationRequested) {
                    throw createCancelledError();
                }

                // Engine và Writer phải thống nhất số dòng.
                if (result.rowCount !== processedRows) {
                    throw new Error(
                        'Số dòng SQL Streaming không khớp với số dòng Writer đã ghi. ' +
                        `Engine: ${result.rowCount}, Writer: ${processedRows}.`
                    );
                }

                progress.report({
                    message:
                        `Đang hoàn tất ${processedRows.toLocaleString('vi-VN')} dòng...`
                });

                /*
                 * Bắt đầu Finalize:
                 * - Đóng stream.
                 * - Chờ file ghi hoàn tất.
                 * - Rename file tạm thành file đích.
                 *
                 * Sau thời điểm này, thao tác commit file được
                 * thực hiện đến cùng để tránh trạng thái file
                 * đích không nhất quán.
                 */
                await activeWriter.finalize();

                writer = undefined;

                postWebviewToast(
                    panel,
                    'success',
                    `Export thành công: ${processedRows.toLocaleString('vi-VN')} dòng.`
                );

            } catch (error) {
                // Dọn Writer và file tạm khi thất bại.
                if (writer) {
                    try {
                        await writer.abort();
                    } catch (cleanupError) {
                        console.error(
                            '[Full Export] Cleanup error:',
                            cleanupError
                        );
                    }

                    writer = undefined;
                }

                if (
                    token.isCancellationRequested ||
                    isCancelled(error)
                ) {
                    postWebviewToast(
                        panel,
                        'info',
                        'Đã hủy Export. File tạm đã được dọn dẹp.'
                    );

                    return;
                }

                console.error('[Full Export]', error);

                postWebviewToast(
                    panel,
                    'error',
                    `Export thất bại: ${getErrorMessage(error)}`
                );
            }
        }
    );
}

/**
 * Export toàn bộ dữ liệu của một bảng.
 */
export async function exportFullTableToFile(
    panel: vscode.WebviewPanel,
    cfg: NamedSqlConfig,
    tableName: string,
    format: unknown,
    defaultBaseName: string
): Promise<void> {
    await runFullExport(
        panel,
        format,
        defaultBaseName,
        `Đang Export toàn bộ bảng ${tableName}...`,
        options => streamFullTableData(
            cfg,
            tableName,
            options
        )
    );
}

/**
 * Export toàn bộ kết quả của một câu SELECT.
 */
export async function exportFullQueryToFile(
    panel: vscode.WebviewPanel,
    cfg: NamedSqlConfig,
    query: string,
    format: unknown,
    defaultBaseName: string
): Promise<void> {

    if (!query || !query.trim()) {
        postWebviewToast(
            panel,
            'error',
            'Không tìm thấy câu SQL đã thực thi để Export.'
        );

        return;
    }

    await runFullExport(
        panel,
        format,
        defaultBaseName,
        'Đang Export toàn bộ kết quả SQL...',
        options => streamFullCustomQueryData(
            cfg,
            query,
            options
        )
    );
}
