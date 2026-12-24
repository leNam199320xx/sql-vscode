import * as vscode from 'vscode';
import * as fs from 'fs';
import { getWebviewContent } from './gridView';
import { SqlTreeDataProvider } from './dbTreeProvider';
import {
    NamedSqlConfig,
    fetchTableData,
    fetchPrimaryKeys,
    fetchTableSchema,
    insertTableRow,
    updateTableRow,
    deleteTableRow,
    executeCustomSql,
    selectDatabaseConfig,
    clearAllPoolsAndCache,
    getConnectionKey,
    fetchTableList
} from './sqlService';

async function getCachedOrLiveTables(
    context: vscode.ExtensionContext,
    cfg: NamedSqlConfig
): Promise<string[]> {
    const storageKey = 'sqlTableListCache::' + getConnectionKey(cfg);
    let tables = context.workspaceState.get<string[]>(storageKey);

    // Sửa thành !tables || tables.length === 0 để tránh kẹt cache rỗng
    if (!tables || tables.length === 0) {
        try {
            tables = await fetchTableList(cfg);
            if (tables.length > 0) {
                await context.workspaceState.update(storageKey, tables);
            }
        } catch {
            tables = [];
        }
    }
    return tables || [];
}
/**
 * Hàm mở hộp thoại lưu tệp CSV hoặc JSON khi nhận yêu cầu từ Webview
 */
async function handleExportMessage(
    panel: vscode.WebviewPanel,
    message: { format: 'csv' | 'json'; content: string },
    defaultBaseName: string
) {
    const ext = message.format === 'csv' ? 'csv' : 'json';
    const cleanName = defaultBaseName.replace(/[^a-zA-Z0-9._-]/g, '_');

    const saveUri = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(`${cleanName}.${ext}`),
        filters: ext === 'csv'
            ? { 'CSV Files': ['csv'] }
            : { 'JSON Files': ['json'] }
    });

    if (!saveUri) {
        return; // Người dùng bấm Cancel
    }

    try {
        fs.writeFileSync(saveUri.fsPath, message.content, 'utf8');
        panel.webview.postMessage({
            command: 'notifyToast',
            type: 'success',
            text: `Đã xuất tệp thành công: ${saveUri.fsPath}`
        });
    } catch (err: any) {
        panel.webview.postMessage({
            command: 'notifyToast',
            type: 'error',
            text: `Lỗi lưu tệp: ${err.message}`
        });
    }
}
/**
 * Mở cửa sổ nhập SQL Query độc lập (không cần chọn bảng trước)
 */
async function openCustomQueryEditor(
    context: vscode.ExtensionContext,
    selectedConfig: NamedSqlConfig
) {
    const dbLabel = selectedConfig.name || selectedConfig.database || 'SQL Server';
    const defaultSql = `-- Truy vấn trên database [${selectedConfig.database}]\nSELECT TOP 100 * FROM INFORMATION_SCHEMA.TABLES`;
    
    // 1. Lấy danh sách tên bảng từ Cache hoặc DB
    const tableNames = await getCachedOrLiveTables(context, selectedConfig);

    const panel = vscode.window.createWebviewPanel(
        'sqlCustomQuery',
        `[${dbLabel}] SQL Query`,
        vscode.ViewColumn.One,
        { enableScripts: true }
    );

    // 2. Truyền tableNames vào tham số thứ 9 (thay cho [] cũ)
    panel.webview.html = getWebviewContent(
        `${dbLabel} - SQL Query`,
        [],
        false,
        Date.now(),
        [],
        [],
        defaultSql,
        true,
        tableNames // <-- Sửa [] thành tableNames
    );

    panel.webview.onDidReceiveMessage(
        async message => {
            if (message.command === 'runCustomSql') {
                try {
                    const { rows: customRows, rowsAffected } = await executeCustomSql(
                        selectedConfig,
                        message.query
                    );

                    panel.webview.html = getWebviewContent(
                        `${dbLabel} - Kết quả truy vấn`,
                        customRows,
                        false,
                        Date.now(),
                        [],
                        [],
                        message.query,
                        true,
                        tableNames // <-- Sửa [] thành tableNames
                    );

                    setTimeout(() => {
                        panel.webview.postMessage({
                            command: 'notifyToast',
                            type: 'success',
                            text: customRows.length > 0
                                ? `Truy vấn trả về ${customRows.length} dòng.`
                                : `Thực thi thành công (${rowsAffected} dòng bị ảnh hưởng).`
                        });
                    }, 150);
                } catch (err: any) {
                    panel.webview.postMessage({
                        command: 'notifyToast',
                        type: 'error',
                        text: `Lỗi SQL: ${err.message}`
                    });
                }
            } else if (message.command === 'exportData') {
                await handleExportMessage(panel, message, `${dbLabel}_query_result`);
            }
        },
        undefined,
        context.subscriptions
    );
}
async function openTableGrid(
    context: vscode.ExtensionContext,
    selectedConfig: NamedSqlConfig,
    tableName: string
) {
    const dbLabel = selectedConfig.name || selectedConfig.database || 'SQL Server';
    const defaultQuery = `SELECT TOP 200 * FROM ${tableName}`;

    await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: `Đang tải ${tableName} (${dbLabel})...`,
            cancellable: false
        },
        async () => {
            try {
                // Lấy song song dữ liệu, khóa chính, schema cột và danh sách bảng gợi ý
                const [{ rows, fromCache, timestamp }, primaryKeys, schemas, tableNames] = await Promise.all([
                    fetchTableData(selectedConfig, tableName, false),
                    fetchPrimaryKeys(selectedConfig, tableName),
                    fetchTableSchema(selectedConfig, tableName),
                    getCachedOrLiveTables(context, selectedConfig)
                ]);

                const panel = vscode.window.createWebviewPanel(
                    'sqlDataGrid',
                    `[${dbLabel}] ${tableName}`,
                    vscode.ViewColumn.One,
                    { enableScripts: true }
                );

                // 1. Render lần đầu (truyền tableName ở tham số thứ 10)
                panel.webview.html = getWebviewContent(
                    `${dbLabel} - ${tableName}`,
                    rows,
                    fromCache,
                    timestamp,
                    primaryKeys,
                    schemas,
                    defaultQuery,
                    false,
                    tableNames,
                    tableName
                );

                panel.webview.onDidReceiveMessage(
                    async message => {
                        if (message.command === 'refresh') {
                            try {
                                const fresh = await fetchTableData(selectedConfig, tableName, true);
                                panel.webview.html = getWebviewContent(
                                    `${dbLabel} - ${tableName}`,
                                    fresh.rows,
                                    fresh.fromCache,
                                    fresh.timestamp,
                                    primaryKeys,
                                    schemas,
                                    defaultQuery,
                                    false,
                                    tableNames,
                                    tableName
                                );
                                setTimeout(() => {
                                    panel.webview.postMessage({
                                        command: 'notifyToast',
                                        type: 'info',
                                        text: `Đã làm mới dữ liệu bảng ${tableName}`
                                    });
                                }, 150);
                            } catch (err: any) {
                                panel.webview.postMessage({
                                    command: 'notifyToast',
                                    type: 'error',
                                    text: `Lỗi làm mới: ${err.message}`
                                });
                            }
                        } else if (message.command === 'saveAll') {
                            try {
                                let inserted = 0;
                                let updated = 0;
                                let deleted = 0;

                                for (const newRow of message.creates || []) {
                                    inserted += await insertTableRow(selectedConfig, tableName, newRow, schemas);
                                }
                                for (const item of message.edits || []) {
                                    updated += await updateTableRow(
                                        selectedConfig,
                                        tableName,
                                        item.originalRow,
                                        item.updatedValues,
                                        primaryKeys
                                    );
                                }
                                for (const delRow of message.deletes || []) {
                                    deleted += await deleteTableRow(selectedConfig, tableName, delRow, primaryKeys);
                                }

                                const fresh = await fetchTableData(selectedConfig, tableName, true);
                                panel.webview.html = getWebviewContent(
                                    `${dbLabel} - ${tableName}`,
                                    fresh.rows,
                                    fresh.fromCache,
                                    fresh.timestamp,
                                    primaryKeys,
                                    schemas,
                                    defaultQuery,
                                    false,
                                    tableNames,
                                    tableName
                                );

                                setTimeout(() => {
                                    panel.webview.postMessage({
                                        command: 'notifyToast',
                                        type: 'success',
                                        text: `Đã lưu thành công: Thêm ${inserted}, Sửa ${updated}, Xóa ${deleted} dòng.`
                                    });
                                }, 150);
                            } catch (err: any) {
                                panel.webview.postMessage({
                                    command: 'notifyToast',
                                    type: 'error',
                                    text: `Lỗi SQL: ${err.message}`
                                });
                            }
                        } else if (message.command === 'runCustomSql') {
                            try {
                                const { rows: customRows, rowsAffected } = await executeCustomSql(
                                    selectedConfig,
                                    message.query
                                );
                                const displayRows = customRows.length > 0 ? customRows : rows;

                                panel.webview.html = getWebviewContent(
                                    `${dbLabel} - Kết quả truy vấn`,
                                    displayRows,
                                    false,
                                    Date.now(),
                                    [],
                                    [],
                                    message.query,
                                    true,
                                    tableNames,
                                    tableName
                                );

                                setTimeout(() => {
                                    panel.webview.postMessage({
                                        command: 'notifyToast',
                                        type: 'success',
                                        text: customRows.length > 0
                                            ? `Truy vấn trả về ${customRows.length} dòng.`
                                            : `Thực thi thành công (${rowsAffected} dòng bị ảnh hưởng).`
                                    });
                                }, 150);
                            } catch (err: any) {
                                panel.webview.postMessage({
                                    command: 'notifyToast',
                                    type: 'error',
                                    text: `Lỗi SQL: ${err.message}`
                                });
                            }
                        } else if (message.command === 'exportData') {
                            await handleExportMessage(panel, message, `${dbLabel}_${tableName}`);
                        }
                    },
                    undefined,
                    context.subscriptions
                );
            } catch (err: any) {
                vscode.window.showErrorMessage(`Lỗi SQL Server: ${err.message}`);
            }
        }
    );
}


export function activate(context: vscode.ExtensionContext) {
    // 1. Khởi tạo và đăng ký Sidebar TreeView (truyền context để dùng workspaceState lưu cache bảng)
    const treeProvider = new SqlTreeDataProvider(context);
    vscode.window.registerTreeDataProvider('sqlConnectionsView', treeProvider);

    // 2. Lệnh mở Grid khi click vào tên Table ở Sidebar
    const openFromTreeCmd = vscode.commands.registerCommand(
        'sql-table-reader.openTableFromTree',
        async (cfg: NamedSqlConfig, tableName: string) => {
            if (cfg && tableName) {
                await openTableGrid(context, cfg, tableName);
            }
        }
    );

    // 3. Lệnh làm mới cây thư mục Sidebar
    const refreshTreeCmd = vscode.commands.registerCommand('sql-table-reader.refreshTree', async () => {
        await treeProvider.refresh();
        vscode.window.showInformationMessage('Đã làm mới danh sách bảng từ SQL Server.');
    });

    // 4. Lệnh đọc dữ liệu bảng qua Command Palette (Ctrl + Shift + P)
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

    // 5. Lệnh xóa toàn bộ Cache (dữ liệu + danh sách bảng) & đóng kết nối
    const clearCacheCmd = vscode.commands.registerCommand('sql-table-reader.clearCache', async () => {
        await clearAllPoolsAndCache();
        await treeProvider.refresh();
        vscode.window.showInformationMessage('Đã xóa toàn bộ Cache (dữ liệu + danh sách bảng) và đóng kết nối.');
    });

    // Lệnh lọc tên bảng trên Sidebar
    const filterTablesCmd = vscode.commands.registerCommand('sql-table-reader.filterTables', async () => {
        const keyword = await vscode.window.showInputBox({
            prompt: 'Nhập từ khóa để lọc danh sách bảng (để trống để hiển thị tất cả)',
            placeHolder: 'Ví dụ: PushNotify, Users, dbo...',
            value: treeProvider.getFilter()
        });

        // Chỉ cập nhật nếu người dùng không bấm Esc hủy bỏ
        if (keyword !== undefined) {
            await treeProvider.setFilter(keyword);
        }
    });

      // Lệnh mở cửa sổ SQL Query trực tiếp (từ Sidebar hoặc Command Palette)
    const openQueryEditorCmd = vscode.commands.registerCommand(
        'sql-table-reader.openQueryEditor',
        async (treeItem?: any) => {
            const cfg = treeItem?.dbConfig || (await selectDatabaseConfig());
            if (cfg) {
                await openCustomQueryEditor(context, cfg);
            }
        }
    );

    // Lệnh xóa nhanh bộ lọc
    const clearFilterCmd = vscode.commands.registerCommand('sql-table-reader.clearFilter', async () => {
        await treeProvider.setFilter('');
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
    context.subscriptions.push(openFromTreeCmd, refreshTreeCmd, readCmd, clearCacheCmd, openQueryEditorCmd, openSettingsCmd, clearFilterCmd, configChangeListener);
}

export async function deactivate() {
    await clearAllPoolsAndCache();
}
