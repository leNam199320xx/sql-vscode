import * as vscode from 'vscode';

// Prevent duplicate registrations if VS Code or an integration invokes activate more than once.
let activationStarted = false;
import { clearAllPoolsAndCache, selectDatabaseConfig } from './sqlService';
import { initSecretStorage, storePassword } from './database/connectionPool';
import { initQueryHistory, getQueryHistory, clearQueryHistory } from './database/queryHistory';
import { registerDbCommands } from './commands/dbCommands';
import { registerFileCommands } from './commands/fileCommands';
import { registerFollowCommands } from './commands/followCommands';
import { stopAllFollows } from './database/tableWatcher';
import { initTableGroups } from './database/tableGroups';
import { registerTableGroupCommands } from './commands/tableGroupCommands';
import { registerDisplayLabelCommands } from './database/displayLabels';
import { registerDataCheckCommands } from './database/dataChecks';
import { initVirtualJoinCache } from './database/virtualJoins';
import { registerMockDataCommand } from './commands/mockDataCommands';
import { initializeSqlScheduler } from './schedule/sqlScheduler';
import { registerSqlScheduleCommands } from './schedule/sqlScheduleCommands';
import { openSqlScheduleConfig } from './schedule/sqlScheduleConfigPanel';
import { openSqlScheduleDashboard } from './schedule/sqlScheduleDashboard';

export function activate(context: vscode.ExtensionContext) {
    if (activationStarted) {
        return;
    }
    activationStarted = true;

    initSecretStorage(context.secrets);
    initQueryHistory(context.globalState);
    initTableGroups(context.globalState);
    registerTableGroupCommands(context);
    registerDisplayLabelCommands(context);
    registerDataCheckCommands(context);
    initVirtualJoinCache(context.globalState);
    initializeSqlScheduler(context);
    registerSqlScheduleCommands(context);
    context.subscriptions.push(
        vscode.commands.registerCommand('sql-table-reader.openSqlScheduleConfig', (scheduleId?: string) => openSqlScheduleConfig(context, scheduleId)),
        vscode.commands.registerCommand('sql-table-reader.openSqlScheduleDashboard', () => openSqlScheduleDashboard(context))
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('sql-table-reader.showQueryHistory', async () => {
            const items = getQueryHistory().map(entry => {
                const firstLine = entry.sql.trim().split(/\r?\n/)[0].slice(0, 120);
                const time = new Date(entry.timestamp).toLocaleString();
                const detail = entry.status === 'error'
                    ? `Lỗi: ${entry.error ?? ''}`
                    : entry.status === 'cancelled'
                        ? 'Đã hủy'
                        : `${entry.rowCount ?? 0} dòng`;
                return {
                    label: firstLine,
                    description: `${entry.connection} / ${entry.database ?? ''} · ${time}`,
                    detail,
                    sql: entry.sql
                };
            });

            if (items.length === 0) {
                vscode.window.showInformationMessage('Chưa có lịch sử truy vấn.');
                return;
            }

            const picked = await vscode.window.showQuickPick(items, {
                placeHolder: 'Chọn một truy vấn để mở trong editor mới',
                matchOnDescription: true,
                matchOnDetail: true
            });

            if (picked) {
                const doc = await vscode.workspace.openTextDocument({
                    language: 'sql',
                    content: picked.sql
                });
                await vscode.window.showTextDocument(doc);
            }
        }),
        vscode.commands.registerCommand('sql-table-reader.clearQueryHistory', async () => {
            await clearQueryHistory();
            vscode.window.showInformationMessage('Đã xóa lịch sử truy vấn.');
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand(
            'sql-table-reader.setPassword',
            async () => {
                const cfg = await selectDatabaseConfig();
                if (!cfg) {
                    return;
                }

                const password = await vscode.window.showInputBox({
                    prompt: `Nhập mật khẩu cho kết nối "${cfg.name || cfg.database}"`,
                    password: true,
                    ignoreFocusOut: true
                });
                if (password === undefined) {
                    return;
                }

                await storePassword(cfg, password);
                vscode.window.showInformationMessage('Đã lưu mật khẩu vào SecretStorage.');
            }
        )
    );

    registerDbCommands(context);
    registerFileCommands(context);
    registerFollowCommands(context);
    registerMockDataCommand(context);
}

export async function deactivate() {
    stopAllFollows();
    await clearAllPoolsAndCache();
    activationStarted = false;
}
