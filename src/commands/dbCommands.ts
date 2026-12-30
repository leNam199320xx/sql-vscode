import * as vscode from 'vscode';

let dbCommandsRegistered = false;
import { SqlTreeDataProvider } from '../dbTreeProvider';
import {
    NamedSqlConfig,
    selectDatabaseConfig,
    clearAllPoolsAndCache,
    fetchViewDefinition,
    fetchStoredProcedureDefinition
} from '../sqlService';
import { openTableGrid, openCustomQueryEditor } from './gridCommands';
import {
    openDataChecksFile,
    parseDataCheckDate,
    runDataChecks
} from '../database/dataChecks';

export function registerDbCommands(context: vscode.ExtensionContext) {
    if (dbCommandsRegistered) {
        return;
    }
    dbCommandsRegistered = true;

    const treeProvider = new SqlTreeDataProvider(context);
    const treeViewRegistration = vscode.window.registerTreeDataProvider('sqlConnectionsView', treeProvider);

    const openFromTreeCmd = vscode.commands.registerCommand(
        'sql-table-reader.openTableFromTree',
        async (cfg: NamedSqlConfig, tableName: string) => {
            if (cfg && tableName) {
                await openTableGrid(context, cfg, tableName);
            }
        }
    );

    const openViewCmd = vscode.commands.registerCommand(
        'sql-table-reader.openViewFromTree',
        async (cfg: NamedSqlConfig, viewName: string) => {
            if (!cfg || !viewName) { return; }

            try {
                const definition = await fetchViewDefinition(cfg, viewName);

                if (!definition) {
                    vscode.window.showWarningMessage(
                        `Không thể đọc định nghĩa View: ${viewName}. Có thể View đã mã hóa hoặc bạn không có quyền truy cập.`
                    );
                    return;
                }

                await openCustomQueryEditor(context, cfg, definition);
            } catch (err: any) {
                vscode.window.showErrorMessage(
                    `Lỗi đọc View ${viewName}: ${err.message}`
                );
            }
        }
    );
    const openViewDataCmd = vscode.commands.registerCommand(
        'sql-table-reader.openViewDataFromTree',
        async (item: any) => {
            const cfg = item?.dbConfig as NamedSqlConfig | undefined;
            const viewName = item?.tableName as string | undefined;

            if (!cfg || !viewName) {
                vscode.window.showErrorMessage(
                    'Không lấy được thông tin kết nối hoặc tên View.'
                );
                return;
            }

            try {
                await openTableGrid(context, cfg, viewName);
            } catch (err: any) {
                vscode.window.showErrorMessage(
                    `Lỗi mở dữ liệu View ${viewName}: ${err.message}`
                );
            }
        }
    );
    const openProcedureCmd = vscode.commands.registerCommand(
        'sql-table-reader.openProcedureFromTree',
        async (cfg: NamedSqlConfig, procedureName: string) => {
            if (!cfg || !procedureName) { return; }

            try {
                const definition = await fetchStoredProcedureDefinition(
                    cfg,
                    procedureName
                );

                if (!definition) {
                    vscode.window.showWarningMessage(
                        `Không thể đọc định nghĩa Stored Procedure: ${procedureName}.`
                    );
                    return;
                }

                await openCustomQueryEditor(context, cfg, definition);
            } catch (err: any) {
                vscode.window.showErrorMessage(
                    `Lỗi đọc Stored Procedure ${procedureName}: ${err.message}`
                );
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

    const checkDataTodayCmd = vscode.commands.registerCommand(
        'sql-table-reader.checkDataToday',
        async (treeItem: any) => {
            const cfg = treeItem?.dbConfig as NamedSqlConfig | undefined;
            const tableName = treeItem?.tableName
                ? String(treeItem.tableName)
                : '';

            if (!cfg || !tableName) {
                return;
            }

            try {
                const result = await vscode.window.withProgress(
                    {
                        location: vscode.ProgressLocation.Notification,
                        title: `Kiểm tra dữ liệu hôm nay: ${tableName}`,
                        cancellable: false
                    },
                    () => runDataChecks(cfg, tableName)
                );

                treeProvider.setDataCheckStatus(
                    cfg,
                    tableName,
                    result
                );

                const detail = result.results
                    .map(item =>
                        `${item.success ? '✓' : '✗'} ${item.name}: ${item.value}`
                    )
                    .join(' | ');

                if (result.success) {
                    vscode.window.showInformationMessage(
                        `Dữ liệu hôm nay đã đầy đủ: ${detail}`
                    );
                } else {
                    vscode.window.showWarningMessage(
                        `Chưa đủ dữ liệu hôm nay: ${detail}`
                    );
                }
            } catch (error) {
                const message = error instanceof Error
                    ? error.message
                    : String(error);
                const action = message.includes('Chưa cấu hình')
                    ? await vscode.window.showWarningMessage(
                        message,
                        'Mở cấu hình'
                    )
                    : undefined;

                if (action === 'Mở cấu hình') {
                    await openDataChecksFile();
                } else if (!action) {
                    vscode.window.showErrorMessage(
                        `Không thể kiểm tra dữ liệu hôm nay: ${message}`
                    );
                }
            }
        }
    );

    const checkDataByDateCmd = vscode.commands.registerCommand(
        'sql-table-reader.checkDataByDate',
        async (treeItem: any) => {
            const cfg = treeItem?.dbConfig as NamedSqlConfig | undefined;
            const tableName = treeItem?.tableName
                ? String(treeItem.tableName)
                : '';

            if (!cfg || !tableName) {
                return;
            }

            const input = await vscode.window.showInputBox({
                title: 'Kiểm tra dữ liệu theo ngày',
                prompt: 'Nhập ngày theo định dạng DD/MM/YYYY',
                placeHolder: 'Ví dụ: 28/12/2026',
                validateInput: value => {
                    if (!value.trim()) {
                        return 'Vui lòng nhập ngày';
                    }
                    return parseDataCheckDate(value)
                        ? undefined
                        : 'Ngày không hợp lệ. Dùng định dạng DD/MM/YYYY';
                }
            });
            if (input === undefined) {
                return;
            }

            const selectedDate = parseDataCheckDate(input);
            if (!selectedDate) {
                return;
            }

            try {
                const result = await vscode.window.withProgress(
                    {
                        location: vscode.ProgressLocation.Notification,
                        title: `Kiểm tra dữ liệu ngày ${input.trim()}: ${tableName}`,
                        cancellable: false
                    },
                    () => runDataChecks(cfg, tableName, selectedDate)
                );

                treeProvider.setDataCheckStatus(
                    cfg,
                    tableName,
                    result
                );

                const detail = result.results
                    .map(item =>
                        `${item.success ? '✓' : '✗'} ${item.name}: ${item.value}`
                    )
                    .join(' | ');
                const message =
                    `Dữ liệu ngày ${input.trim()}: ${detail}`;

                if (result.success) {
                    vscode.window.showInformationMessage(message);
                } else {
                    vscode.window.showWarningMessage(message);
                }
            } catch (error) {
                const message = error instanceof Error
                    ? error.message
                    : String(error);
                vscode.window.showErrorMessage(
                    `Không thể kiểm tra dữ liệu ngày ${input.trim()}: ${message}`
                );
            }
        }
    );

    const configChangeListener = vscode.workspace.onDidChangeConfiguration(async e => {
        if (e.affectsConfiguration('sql-table-reader.connections')) {
            await clearAllPoolsAndCache();
            await treeProvider.refresh();
        }
    });

    context.subscriptions.push(
        treeViewRegistration,
        openFromTreeCmd,
        openQueryEditorCmd,
        refreshTreeCmd,
        filterTablesCmd,
        clearFilterCmd,
        readCmd,
        clearCacheCmd,
        openSettingsCmd,
        configChangeListener,
        openViewCmd,
        openViewDataCmd,
        openProcedureCmd,
        checkDataTodayCmd,
        checkDataByDateCmd
    );
}