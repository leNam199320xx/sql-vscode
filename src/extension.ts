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
import { initializeSqlExtensionSettings } from './settings/sqlExtensionSettings';
import { registerProjectManagement } from './projects/projectCommands.js';
import { openSqlExtensionSettings } from './settings/sqlExtensionSettingsPanel';
import { initializeScheduleResultStore, openScheduleResult } from './schedule/scheduleResultStore';
import { initializeSecurity, migrateConnectionPasswords } from './security/securityService';
import { openQueryHistoryDashboard } from './commands/queryHistoryDashboard';
import { openSchemaDesigner } from './commands/schemaDesignerPanel';
import { openDataImportWizard } from './commands/dataImportWizard';
import { openCustomQueryEditor } from './commands/queryEditorPanel';
import { initializeSqlExecutionMonitor, openSqlExecutionMonitor, clearSqlExecutionLogs, showSqlExecutionOutput } from './sqlMonitor/sqlExecutionMonitor';

export function activate(context: vscode.ExtensionContext) {
    if (activationStarted) {
        return;
    }
    activationStarted = true;

    initializeSqlExtensionSettings(context);
    initializeSqlExecutionMonitor(context);
    context.subscriptions.push(
        vscode.commands.registerCommand('sql-table-reader.openSqlExecutionMonitor', () => openSqlExecutionMonitor()),
        vscode.commands.registerCommand('sql-table-reader.clearSqlExecutionLogs', async () => {
            const answer = await vscode.window.showWarningMessage('Xóa toàn bộ SQL execution logs?', { modal: true }, 'Xóa');
            if (answer === 'Xóa') {
                clearSqlExecutionLogs();
                vscode.window.showInformationMessage('Đã xóa SQL execution logs.');
            }
        }),
        vscode.commands.registerCommand('sql-table-reader.showSqlExecutionOutput', () => showSqlExecutionOutput())
    );

    initializeSecurity(context);
    initSecretStorage(context.secrets);
    void migrateConnectionPasswords().catch(error => {
        const message = error instanceof Error ? error.message : String(error);
        vscode.window.showWarningMessage(`Không thể chuyển password cũ sang SecretStorage: ${message}. Password cũ được giữ nguyên trong Settings để tránh mất kết nối.`);
    });
    initQueryHistory(context.globalState);
    initTableGroups(context.globalState);
    registerTableGroupCommands(context);
    registerProjectManagement(context);
    registerDisplayLabelCommands(context);
    registerDataCheckCommands(context);
    initVirtualJoinCache(context.globalState);
    initializeScheduleResultStore(context);
    initializeSqlScheduler(context);
    registerSqlScheduleCommands(context);
    context.subscriptions.push(
        vscode.commands.registerCommand('sql-table-reader.openSqlScheduleConfig', (scheduleId?: string) => openSqlScheduleConfig(context, scheduleId)),
        vscode.commands.registerCommand('sql-table-reader.openSqlScheduleDashboard', () => openSqlScheduleDashboard(context)),
        vscode.commands.registerCommand('sql-table-reader.openExtensionSettings', () => openSqlExtensionSettings(context)),
        vscode.commands.registerCommand('sql-table-reader.openScheduleResult', (filePath: string) => openScheduleResult(filePath))
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('sql-table-reader.openSchemaDesigner', () => openSchemaDesigner())
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('sql-table-reader.openDataImportWizard', () => openDataImportWizard())
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('sql-table-reader.showQueryHistory', () => openQueryHistoryDashboard(context)),
        vscode.commands.registerCommand('sql-table-reader.openQueryHistoryDashboard', () => openQueryHistoryDashboard(context)),
        vscode.commands.registerCommand('sql-table-reader.openQueryFromHistory', async (entry: { sql: string; connection: string; database?: string }, runNow = false) => {
            const configured = vscode.workspace.getConfiguration('sql-table-reader').get<any[]>('connections', []);
            let cfg = configured.find(item =>
                (item.name || item.server) === entry.connection &&
                (!entry.database || item.database === entry.database)
            );
            if (!cfg) cfg = await selectDatabaseConfig();
            if (!cfg) return;
            await openCustomQueryEditor(context, cfg, entry.sql, Boolean(runNow));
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
