import * as vscode from 'vscode';

import {
    FollowTarget,
    NewRowsEvent,
    describeTarget,
    startFollow,
    stopFollow
} from '../database/tableWatcher';

const OPEN_ACTION = 'Mở bảng';

/**
 * Tách "schema.table" hoặc "[schema].[table]" thành schema và tên bảng.
 */
export function parseTableName(fullName: string): { schema: string; table: string } {
    const parts = fullName
        .split('.')
        .map(part => part.trim().replace(/^\[|\]$/g, ''))
        .filter(Boolean);

    const table = parts.pop() || '';
    const schema = parts.pop() || 'dbo';

    return { schema, table };
}

function formatNewRowsMessage(event: NewRowsEvent): string {
    const desc = describeTarget(event.target);
    const change = event.newRows > 0
        ? `có thêm ${event.newRows} dòng`
        : 'có dữ liệu mới';

    return `Bảng ${desc} ${change} (tổng ${event.total} dòng).`;
}

/**
 * Bắt đầu theo dõi bảng và hiện thông báo khi có dữ liệu mới.
 */
export async function followTarget(target: FollowTarget): Promise<void> {
    const desc = describeTarget(target);

    try {
        const started = await startFollow(
            target,
            event => {
                vscode.window
                    .showInformationMessage(formatNewRowsMessage(event), OPEN_ACTION)
                    .then(choice => {
                        if (choice === OPEN_ACTION) {
                            void vscode.commands.executeCommand(
                                'sql-table-reader.openTableFromTree',
                                event.target.cfg,
                                `${event.target.schema}.${event.target.table}`
                            );
                        }
                    });
            },
            (failed, message) => {
                vscode.window.showWarningMessage(
                    `Theo dõi ${describeTarget(failed)} gặp lỗi: ${message}`
                );
            }
        );

        if (!started) {
            vscode.window.showInformationMessage(`Bảng ${desc} đã được theo dõi.`);
            return;
        }

        const seconds = vscode.workspace
            .getConfiguration('sql-table-reader')
            .get<number>('followIntervalSeconds', 60);

        vscode.window.showInformationMessage(
            `Đang theo dõi ${desc}. Kiểm tra mỗi ${Math.max(10, seconds)} giây.`
        );
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        vscode.window.showErrorMessage(`Không thể theo dõi ${desc}: ${message}`);
    }
}

/**
 * Dừng theo dõi bảng và báo kết quả.
 */
export function unfollowTarget(target: FollowTarget): boolean {
    const desc = describeTarget(target);
    const stopped = stopFollow(target);

    if (stopped) {
        vscode.window.showInformationMessage(`Đã bỏ theo dõi ${desc}.`);
    } else {
        vscode.window.showInformationMessage(`Bảng ${desc} chưa được theo dõi.`);
    }

    return stopped;
}
