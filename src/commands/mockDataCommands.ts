import * as vscode from 'vscode';
import {
    executeCustomSql,
    fetchTableSchema,
    selectDatabaseConfig,
    type NamedSqlConfig
} from '../sqlService';
import { generateMockInsertSql } from '../database/mockDataGenerator';

function isSupportedConfig(config: NamedSqlConfig): boolean {
    return ['mssql', 'sqlite', 'mysql', 'postgres'].includes(config.provider ?? 'mssql');
}

export function registerMockDataCommand(context: vscode.ExtensionContext): void {
    const disposable = vscode.commands.registerCommand(
        'sql-table-reader.generateMockData',
        async (treeItem?: any) => {
            const config = (treeItem?.dbConfig as NamedSqlConfig | undefined)
                ?? await selectDatabaseConfig();
            if (!config) {
                return;
            }
            if (!isSupportedConfig(config)) {
                vscode.window.showErrorMessage('Provider hiện tại chưa được hỗ trợ tạo Mock Data.');
                return;
            }

            const tableName = typeof treeItem?.tableName === 'string'
                ? treeItem.tableName
                : await vscode.window.showInputBox({
                    title: 'Mock Data Generator',
                    prompt: 'Nhập tên bảng cần tạo dữ liệu',
                    placeHolder: 'dbo.Customers'
                });
            if (!tableName?.trim()) {
                return;
            }

            const rowInput = await vscode.window.showInputBox({
                title: 'Mock Data Generator',
                prompt: 'Số dòng cần tạo (1–10.000)',
                value: '100',
                validateInput: value => {
                    const count = Number(value);
                    return Number.isInteger(count) && count >= 1 && count <= 10000
                        ? undefined
                        : 'Nhập số nguyên từ 1 đến 10.000.';
                }
            });
            if (rowInput === undefined) {
                return;
            }

            try {
                const schema = await vscode.window.withProgress(
                    {
                        location: vscode.ProgressLocation.Notification,
                        title: `Đọc cấu trúc bảng ${tableName}`,
                        cancellable: false
                    },
                    () => fetchTableSchema(config, tableName)
                );
                const generated = generateMockInsertSql(
                    config,
                    tableName,
                    schema,
                    { rowCount: Number(rowInput) }
                );

                const document = await vscode.workspace.openTextDocument({
                    language: 'sql',
                    content: generated.sql
                });
                await vscode.window.showTextDocument(document, vscode.ViewColumn.Beside);

                const action = await vscode.window.showInformationMessage(
                    `Đã sinh ${generated.rowCount} dòng mock cho ${tableName}. Bạn có thể xem/sửa SQL trước khi insert.`,
                    'Insert vào database',
                    'Lưu SQL',
                    'Đóng'
                );

                if (action === 'Lưu SQL') {
                    const uri = await vscode.window.showSaveDialog({
                        defaultUri: vscode.Uri.file(`mock-${tableName.replace(/[^a-zA-Z0-9_-]/g, '_')}.sql`),
                        filters: { 'SQL Files': ['sql'] }
                    });
                    if (uri) {
                        await vscode.workspace.fs.writeFile(uri, Buffer.from(generated.sql, 'utf8'));
                        vscode.window.showInformationMessage('Đã lưu file Mock SQL.');
                    }
                    return;
                }

                if (action !== 'Insert vào database') {
                    return;
                }

                const confirm = await vscode.window.showWarningMessage(
                    `Bạn sắp INSERT ${generated.rowCount} dòng vào ${tableName} trên kết nối "${config.name}". Thao tác này sẽ ghi dữ liệu thật. Tiếp tục?`,
                    { modal: true },
                    'Xác nhận INSERT'
                );
                if (confirm !== 'Xác nhận INSERT') {
                    return;
                }

                await vscode.window.withProgress(
                    {
                        location: vscode.ProgressLocation.Notification,
                        title: `Đang insert mock data vào ${tableName}`,
                        cancellable: false
                    },
                    async () => {
                        for (const statement of generated.statements) {
                            await executeCustomSql(config, statement, 1, 100);
                        }
                    }
                );
                vscode.window.showInformationMessage(
                    `Đã thực thi lệnh tạo ${generated.rowCount} dòng mock cho ${tableName}.`
                );
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                vscode.window.showErrorMessage(`Mock Data Generator: ${message}`);
            }
        }
    );

    context.subscriptions.push(disposable);
}
