import * as vscode from 'vscode';
import { SqlTreeDataProvider } from '../dbTreeProvider';
import {
    NamedSqlConfig,
    selectDatabaseConfig,
    clearAllPoolsAndCache
} from '../sqlService';
import { openTableGrid, openCustomQueryEditor } from './gridCommands';

export function registerDbCommands(context: vscode.ExtensionContext) {
    const treeProvider = new SqlTreeDataProvider(context);
    vscode.window.registerTreeDataProvider('sqlConnectionsView', treeProvider);

    const openFromTreeCmd = vscode.commands.registerCommand(
        'sql-table-reader.openTableFromTree',
        async (cfg: NamedSqlConfig, tableName: string) => {
            if (cfg && tableName) {
                await openTableGrid(context, cfg, tableName);
            }
        }
    );

    const openQueryEditorCmd = vscode.commands.registerCommand(
        'sql-table-reader.openQueryEditor',
        async (treeItem?: any) => {
            const cfg = treeItem?.dbConfig || (await selectDatabaseConfig());
            if (cfg) {
                await openCustomQueryEditor(context, cfg);
            }
        }
    );

    const refreshTreeCmd = vscode.commands.registerCommand('sql-table-reader.refreshTree', async () => {
        await treeProvider.refresh();
        vscode.window.showInformationMessage('Đã làm mới danh sách bảng từ SQL Server.');
    });

    const filterTablesCmd = vscode.commands.registerCommand('sql-table-reader.filterTables', async () => {
        const keyword = await vscode.window.showInputBox({
            prompt: 'Nhập từ khóa để lọc danh sách bảng (để trống để hiển thị tất cả)',
            placeHolder: 'Ví dụ: PushNotify, Users, dbo...',
            value: treeProvider.getFilter()
        });

        if (keyword !== undefined) {
            await treeProvider.setFilter(keyword);
        }
    });

    const clearFilterCmd = vscode.commands.registerCommand('sql-table-reader.clearFilter', async () => {
        await treeProvider.setFilter('');
    });

    const readCmd = vscode.commands.registerCommand('sql-table-reader.readTable', async () => {
        const selectedConfig = await selectDatabaseConfig();
        if (!selectedConfig) {
            return;
        }

        const tableName = await vscode.window.showInputBox({
            prompt: `[${selectedConfig.name || selectedConfig.database}] Nhập tên bảng muốn đọc`,
            placeHolder: 'dbo.TenBang'
        });

        if (tableName) {
            await openTableGrid(context, selectedConfig, tableName);
        }
    });

    const clearCacheCmd = vscode.commands.registerCommand('sql-table-reader.clearCache', async () => {
        await clearAllPoolsAndCache();
        await treeProvider.refresh();
        vscode.window.showInformationMessage('Đã xóa toàn bộ Cache và đóng kết nối SQL Server.');
    });

    const openSettingsCmd = vscode.commands.registerCommand('sql-table-reader.openSettings', async () => {
        await vscode.commands.executeCommand('workbench.action.openSettings', 'sql-table-reader.connections');
    });

    const configChangeListener = vscode.workspace.onDidChangeConfiguration(async e => {
        if (e.affectsConfiguration('sql-table-reader.connections')) {
            await clearAllPoolsAndCache();
            await treeProvider.refresh();
        }
    });

    context.subscriptions.push(
        openFromTreeCmd,
        openQueryEditorCmd,
        refreshTreeCmd,
        filterTablesCmd,
        clearFilterCmd,
        readCmd,
        clearCacheCmd,
        openSettingsCmd,
        configChangeListener
    );
}