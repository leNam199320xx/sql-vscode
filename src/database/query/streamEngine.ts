
import * as vscode from 'vscode';

import type {
    NamedSqlConfig,
    SqlStreamOptions,
    SqlStreamResult
} from '../types';

import { getOrCreatePool } from '../connectionPool';

/**
 * Tạo lỗi khi người dùng hủy Export.
 */
function createCancelledError(): Error {
    const error = new Error('Export đã bị hủy.');

    (error as Error & { code?: string }).code =
        'EXPORT_CANCELLED';

    return error;
}

/**
 * Kiểm tra trạng thái Cancellation.
 */
function isExportCancelled(
    token?: vscode.CancellationToken
): boolean {
    return token?.isCancellationRequested === true;
}

/**
 * Chuẩn hóa lỗi.
 */
function normalizeError(reason: unknown): Error {
    return reason instanceof Error
        ? reason
        : new Error(String(reason));
}

/**
 * SQL Streaming Engine.
 *
 * Đặc điểm:
 * - Không tích lũy toàn bộ recordset trong bộ nhớ.
 * - Callback được xử lý tuần tự.
 * - Pause khi có công việc đang chờ.
 * - Chỉ Resume khi hàng đợi đã được xử lý hết.
 * - Không nhận thêm dữ liệu sau khi có lỗi hoặc Cancel.
 * - Chờ callback đang chạy hoàn tất trước khi reject.
 */
export async function streamQueryRows(
    cfg: NamedSqlConfig,
    queryText: string,
    options: SqlStreamOptions
): Promise<SqlStreamResult> {

    if (isExportCancelled(options.cancellationToken)) {
        throw createCancelledError();
    }

    const pool = await getOrCreatePool(cfg);

    if (isExportCancelled(options.cancellationToken)) {
        throw createCancelledError();
    }

    const request = pool.request();

    for (const parameter of options.parameters ?? []) {
        request.input(parameter.name, parameter.value as any);
    }

    request.stream = true;

    return new Promise<SqlStreamResult>((resolve, reject) => {
        let settled = false;
        let stopRequested = false;
        let doneReceived = false;

        let terminalError: Error | undefined;

        let columns: string[] = [];
        let rowCount = 0;

        let pendingWork: Promise<void> = Promise.resolve();
        let pendingCount = 0;

        let requestPaused = false;

        let cancellationDisposable: vscode.Disposable | undefined;

        /**
         * Dọn listener và cancellation subscription.
         */
        const cleanup = () => {
            cancellationDisposable?.dispose();
            cancellationDisposable = undefined;

            request.removeListener('recordset', onRecordset);
            request.removeListener('row', onRow);
            request.removeListener('error', onError);
            request.removeListener('done', onDone);
        };

        /**
         * Kết thúc Promise với lỗi.
         */
        const finishFailure = (error: Error) => {
            if (settled) {
                return;
            }

            settled = true;
            cleanup();

            reject(error);
        };

        /**
         * Kết thúc Promise thành công.
         */
        const finishSuccess = (result: SqlStreamResult) => {
            if (settled) {
                return;
            }

            settled = true;
            cleanup();

            resolve(result);
        };

        /**
         * Yêu cầu dừng Request.
         *
         * Không reject ngay lập tức vì callback đang chạy
         * có thể vẫn đang ghi dữ liệu vào Writer.
         */
        const requestStop = (
            reason: unknown,
            cancelRequest = true
        ) => {
            if (settled || stopRequested) {
                return;
            }

            stopRequested = true;
            terminalError = normalizeError(reason);

            if (requestPaused) {
                requestPaused = false;
            }

            if (cancelRequest) {
                try {
                    request.cancel();
                } catch {
                    // Request có thể đã kết thúc.
                }
            }

            // Chờ callback đang xử lý kết thúc trước khi reject.
            pendingWork.then(() => {
                finishFailure(
                    terminalError ||
                    new Error('Streaming đã dừng.')
                );
            });
        };

        /**
         * Tạm dừng Request khi bắt đầu có công việc chờ.
         */
        const pauseRequest = () => {
            if (requestPaused || stopRequested || settled) {
                return;
            }

            try {
                request.pause();
                requestPaused = true;
            } catch (error) {
                requestStop(error);
            }
        };

        /**
         * Tiếp tục Request khi toàn bộ hàng đợi đã được xử lý.
         */
        const resumeRequestIfIdle = () => {
            if (
                !requestPaused ||
                stopRequested ||
                settled ||
                doneReceived ||
                pendingCount > 0
            ) {
                return;
            }

            requestPaused = false;

            try {
                request.resume();
            } catch (error) {
                requestStop(error);
            }
        };

        /**
         * Đưa callback vào hàng đợi tuần tự.
         *
         * Không tạo nhiều luồng callback song song.
         */
        const enqueueCallback = (
            callback: () => void | Promise<void>
        ) => {
            if (settled || stopRequested) {
                return;
            }

            if (pendingCount === 0) {
                pauseRequest();

                if (stopRequested) {
                    return;
                }
            }

            pendingCount++;

            const task = pendingWork.then(async () => {
                if (settled || stopRequested) {
                    return;
                }

                await callback();
            });

            pendingWork = task
                .then(() => {
                    pendingCount--;

                    resumeRequestIfIdle();
                })
                .catch(error => {
                    pendingCount = Math.max(0, pendingCount - 1);

                    requestStop(error);
                });
        };

        /**
         * Xử lý metadata cột.
         */
        const onRecordset = (metadata: any) => {
            if (settled || stopRequested) {
                return;
            }

            columns = Object.keys(metadata || {});

            if (!options.onColumns) {
                return;
            }

            const currentColumns = columns.slice();

            enqueueCallback(async () => {
                await options.onColumns!(currentColumns);
            });
        };

        /**
         * Xử lý từng dòng dữ liệu.
         */
        const onRow = (row: Record<string, any>) => {
            if (settled || stopRequested) {
                return;
            }

            enqueueCallback(async () => {
                await options.onRow(row);

                // Chỉ đếm dòng sau khi callback thành công.
                rowCount++;
            });
        };

        /**
         * Xử lý SQL Request error.
         */
        const onError = (error: Error) => {
            if (settled || stopRequested) {
                return;
            }

            requestStop(error);
        };

        /**
         * Xử lý khi SQL Request hoàn thành.
         *
         * Chờ toàn bộ callback đã nhận được xử lý xong
         * trước khi trả kết quả cho Controller.
         */
        const onDone = (result: any) => {
            if (settled || stopRequested) {
                return;
            }

            doneReceived = true;

            pendingWork
                .then(() => {
                    if (settled) {
                        return;
                    }

                    if (stopRequested) {
                        finishFailure(
                            terminalError ||
                            new Error('Streaming đã dừng.')
                        );

                        return;
                    }

                    if (isExportCancelled(options.cancellationToken)) {
                        finishFailure(createCancelledError());
                        return;
                    }

                    finishSuccess({
                        columns,
                        rowCount,
                        rowsAffected: Array.isArray(result?.rowsAffected)
                            ? result.rowsAffected
                            : []
                    });
                })
                .catch(error => {
                    finishFailure(normalizeError(error));
                });
        };

        // Đăng ký SQL Request events.
        request.on('recordset', onRecordset);
        request.on('row', onRow);
        request.on('error', onError);
        request.on('done', onDone);

        // Đăng ký Cancellation.
        if (options.cancellationToken) {
            cancellationDisposable =
                options.cancellationToken.onCancellationRequested(() => {
                    requestStop(createCancelledError());
                });
        }

        // Kiểm tra lại trước khi thực thi query.
        if (isExportCancelled(options.cancellationToken)) {
            requestStop(createCancelledError());
            return;
        }

        try {
            request.query(queryText).catch(error => {
                onError(normalizeError(error));
            });
        } catch (error) {
            requestStop(error);
        }
    });
}
