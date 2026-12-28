import * as vscode from 'vscode';
import { getWebviewContent } from '../gridView';
import {
    exportFullTableToFile,
    exportFullQueryToFile
} from '../export/fullExportController';
import {
    NamedSqlConfig,
    fetchTableData,
    fetchPrimaryKeys,
    fetchTableSchema,
    saveTableChanges,
    executeCustomSql
} from '../sqlService';
import { getCachedOrLiveTables, postWebviewToast, handleExportMessage, extractSingleTableName } from './gridHelpers';
import { addQueryHistory } from '../database/queryHistory';
import { getCreateTableScript } from '../database/createTableScript';
import { followTarget, parseTableName, unfollowTarget } from './followActions';

export async function openTableGrid(
    context: vscode.ExtensionContext,
    selectedConfig: NamedSqlConfig,
    tableName: string
) {
    const dbLabel = selectedConfig.name || selectedConfig.database || 'SQL Server';
    const defaultQuery = `SELECT TOP 200 * FROM ${tableName}`;
    let lastExecutedQuery: string | undefined;
    let activeGridRequest: { cancel(): void } | undefined;
    await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: `Đang tải ${tableName} (${dbLabel})...`,
            cancellable: false
        },
        async () => {
            try {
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
                    {
                        enableScripts: true,
                        localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'wwwroot')]
                    }
                );

                const renderTable = (dataRows: any[], isCached: boolean, ts: number) => {
                    panel.webview.html = getWebviewContent(
                        panel.webview,
                        context.extensionUri,
                        `${dbLabel} - ${tableName}`,
                        dataRows,
                        isCached,
                        ts,
                        primaryKeys,
                        schemas,
                        defaultQuery,
                        false,
                        tableNames,
                        tableName
                    );
                };

                renderTable(rows, fromCache, timestamp);

                panel.webview.onDidReceiveMessage(
                    async message => {
                        if (message.command === 'refresh') {
                            try {
                                const fresh = await fetchTableData(selectedConfig, tableName, true);
                                renderTable(fresh.rows, fresh.fromCache, fresh.timestamp);
                                postWebviewToast(panel, 'info', `Đã làm mới dữ liệu bảng ${tableName}`);
                            } catch (err: any) {
                                postWebviewToast(panel, 'error', `Lỗi làm mới: ${err.message}`);
                            }
                        } else if (message.command === 'saveAll') {
                            try {
                                let inserted = 0;
                                let updated = 0;
                                let deleted = 0;

                                const summary = await saveTableChanges(
                                    selectedConfig,
                                    tableName,
                                    {
                                        creates: message.creates || [],
                                        edits: message.edits || [],
                                        deletes: message.deletes || []
                                    },
                                    schemas,
                                    primaryKeys
                                );

                                inserted = summary.inserted;
                                updated = summary.updated;
                                deleted = summary.deleted;
                                const fresh = await fetchTableData(selectedConfig, tableName, true);
                                renderTable(fresh.rows, fresh.fromCache, fresh.timestamp);
                                postWebviewToast(
                                    panel,
                                    'success',
                                    `Đã lưu thành công: Thêm ${inserted}, Sửa ${updated}, Xóa ${deleted} dòng.`
                                );
                            } catch (err: any) {
                                postWebviewToast(panel, 'error', `Lỗi SQL: ${err.message}`);
                            }
                        } else if (message.command === 'runCustomSql') {
                            try {
                                const queryText = typeof message.query === 'string'
                                    ? message.query
                                    : '';

                                const detectedTable = extractSingleTableName(queryText);
                                const targetTable = detectedTable || tableName;

                                const [queryResult, detectedPks, detectedSchemas] = await Promise.all([
                                    executeCustomSql(selectedConfig, queryText, message.page || 1, 100, {
                                        onRequest: request => {
                                            activeGridRequest = request;
                                        }
                                    }),
                                    detectedTable
                                        ? fetchPrimaryKeys(selectedConfig, detectedTable)
                                        : Promise.resolve(primaryKeys),
                                    detectedTable
                                        ? fetchTableSchema(selectedConfig, detectedTable)
                                        : Promise.resolve(schemas)
                                ]);

                                // Chỉ cập nhật khi truy vấn thực thi thành công.
                                lastExecutedQuery = queryText;
                                void addQueryHistory({
                                    sql: queryText,
                                    connection: selectedConfig.name || selectedConfig.server,
                                    database: selectedConfig.database,
                                    timestamp: Date.now(),
                                    status: 'success',
                                    rowCount: queryResult.rows.length
                                });

                                const displayRows = queryResult.rows.length > 0
                                    ? queryResult.rows
                                    : rows;

                                panel.webview.html = getWebviewContent(
                                    panel.webview,
                                    context.extensionUri,
                                    `${dbLabel} - ${targetTable}`,
                                    displayRows,
                                    false,
                                    Date.now(),
                                    detectedPks,
                                    detectedSchemas,
                                    queryText,
                                    true,
                                    tableNames,
                                    targetTable,
                                    queryResult
                                );

                                const msg = queryResult.isPaginated
                                    ? `Trang ${queryResult.page} (${queryResult.rows.length}/${queryResult.totalRows} dòng).`
                                    : (queryResult.rows.length > 0
                                        ? `Truy vấn trả về ${queryResult.rows.length} dòng.`
                                        : `Thực thi thành công (${queryResult.rowsAffected} dòng bị ảnh hưởng).`);

                                postWebviewToast(panel, 'success', msg);

                            } catch (err: any) {
                                const cancelled = err?.code === 'ECANCEL' || err?.message === 'Canceled.';
                                void addQueryHistory({
                                    sql: typeof message.query === 'string' ? message.query : '',
                                    connection: selectedConfig.name || selectedConfig.server,
                                    database: selectedConfig.database,
                                    timestamp: Date.now(),
                                    status: cancelled ? 'cancelled' : 'error',
                                    error: cancelled ? undefined : String(err?.message ?? err)
                                });
                                if (cancelled) {
                                    postWebviewToast(panel, 'info', 'Đã hủy truy vấn.');
                                } else {
                                    postWebviewToast(panel, 'error', `Lỗi SQL: ${err.message}`);
                                }
                            }
                        } else if (message.command === 'cancelQuery') {
                            if (activeGridRequest) {
                                activeGridRequest.cancel();
                                postWebviewToast(panel, 'info', 'Đã hủy truy vấn.');
                            } else {
                                postWebviewToast(panel, 'info', 'Không có truy vấn nào đang chạy.');
                            }
                        } else if (message.command === 'getCreateTableScript') {
                            try {
                                const script = await getCreateTableScript(
                                    selectedConfig,
                                    String(message.schema || 'dbo'),
                                    String(message.table || '')
                                );
                                panel.webview.postMessage({ command: 'createTableScript', script });
                            } catch (err: any) {
                                panel.webview.postMessage({
                                    command: 'createTableScriptError',
                                    error: err?.message ?? String(err)
                                });
                            }
                        } else if (message.command === 'followTable') {
                            const { schema, table } = parseTableName(tableName);
                            await followTarget({ cfg: selectedConfig, schema, table });
                        } else if (message.command === 'unfollowTable') {
                            const { schema, table } = parseTableName(tableName);
                            unfollowTarget({ cfg: selectedConfig, schema, table });
                        } else if (message.command === 'exportData') {
                            await handleExportMessage(
                                panel,
                                message,
                                `${dbLabel}_${tableName}`
                            );

                        } else if (message.command === 'exportFullTable') {
                            await exportFullTableToFile(
                                panel,
                                selectedConfig,
                                tableName,
                                message.format,
                                `${dbLabel}_${tableName}`
                            );

                        } else if (message.command === 'exportFullQuery') {
                            if (!lastExecutedQuery) {
                                postWebviewToast(
                                    panel,
                                    'error',
                                    'Chưa có câu SQL nào được thực thi thành công.'
                                );
                                return;
                            }

                            await exportFullQueryToFile(
                                panel,
                                selectedConfig,
                                lastExecutedQuery,
                                message.format,
                                `${dbLabel}_query_result`
                            );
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
