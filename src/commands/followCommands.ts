import * as vscode from 'vscode';

import type { NamedSqlConfig } from '../database/types';
import { selectDatabaseConfig } from '../sqlService';
import {
    FollowTarget,
    describeTarget,
    listFollows
} from '../database/tableWatcher';
import {
    followTarget,
    parseTableName,
    unfollowTarget
} from './followActions';

/**
 * Lấy bảng cần theo dõi: từ item sidebar, hoặc hỏi người dùng khi gọi từ Command Palette.
 */
async function resolveTarget(treeItem?: any): Promise<FollowTarget | undefined> {
    if (treeItem?.dbConfig && treeItem?.tableName) {
        const { schema, table } = parseTableName(String(treeItem.tableName));
        return { cfg: treeItem.dbConfig as NamedSqlConfig, schema, table };
    }

    const cfg = await selectDatabaseConfig();
    if (!cfg) {
        return undefined;
    }

    const input = await vscode.window.showInputBox({
        prompt: 'Nhập tên bảng cần theo dõi (ví dụ dbo.Orders)',
        ignoreFocusOut: true
    });

    if (!input || !input.trim()) {
        return undefined;
    }

    const { schema, table } = parseTableName(input);
    return { cfg, schema, table };
}

/**
 * Đăng ký lệnh theo dõi và bỏ theo dõi bảng.
 */
export function registerFollowCommands(context: vscode.ExtensionContext): void {
    const followCmd = vscode.commands.registerCommand(
        'sql-table-reader.followTable',
        async (treeItem?: any) => {
            const target = await resolveTarget(treeItem);
            if (target && target.table) {
                await followTarget(target);
            }
        }
    );

    const unfollowCmd = vscode.commands.registerCommand(
        'sql-table-reader.unfollowTable',
        async (treeItem?: any) => {
            // Từ sidebar: bỏ theo dõi đúng bảng đã chọn.
            if (treeItem?.dbConfig && treeItem?.tableName) {
                const { schema, table } = parseTableName(String(treeItem.tableName));
                unfollowTarget({ cfg: treeItem.dbConfig, schema, table });
                return;
            }

            // Từ Command Palette: chọn trong danh sách đang theo dõi.
            const targets = listFollows();

            if (targets.length === 0) {
                vscode.window.showInformationMessage('Chưa theo dõi bảng nào.');
                return;
            }

            const picked = await vscode.window.showQuickPick(
                targets.map(target => ({
                    label: describeTarget(target),
                    target
                })),
                { placeHolder: 'Chọn bảng cần bỏ theo dõi' }
            );

            if (picked) {
                unfollowTarget(picked.target);
            }
        }
    );

    context.subscriptions.push(followCmd, unfollowCmd);
}
