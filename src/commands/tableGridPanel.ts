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
import {
    loadDisplayLabels,
    promptColumnDisplayLabel,
    promptValueDisplayLabel,
    promptGlobalValueDisplayLabel,
    promptColumnValueOptions,
    resolveDisplayLabels
} from '../database/displayLabels';
import {
    analyzeSqlBatch,
    extractEditableTableSource
} from '../database/resultSetSource';
import { hydrateVirtualJoins } from '../database/virtualJoins';
import { resolveVirtualJoinTargetConfig } from '../database/virtualJoinConnections';
import { configureVirtualJoin } from '../database/virtualJoinWizard';
import { invalidateTableCache } from '../database/queryCache';
import { getConnectionKey } from '../database/connectionPool';
import { openSqlScheduleConfig } from '../schedule/sqlScheduleConfigPanel';

function normalizeTableName(tableName: string): string {
    return tableName
        .replace(/\s*\.\s*/g, '.')
        .replace(/[\[\]]/g, '')
        .toLowerCase();
}

function buildDefaultGridQuery(
    config: NamedSqlConfig,
    tableName: string,
    filter?: { column: string; value: unknown }
): string {
    const provider = config.provider ?? 'mssql';
    const quote = (identifier: string): string => {
        if (provider === 'mssql') return '[' + identifier.replace(/]/g, ']]') + ']';
        if (provider === 'mysql') return '`' + identifier.replace(/`/g, '``') + '`';
        return '"' + identifier.replace(/"/g, '""') + '"';
    };
    const value = filter?.value;
    const literal = value === null || value === undefined ? 'NULL'
        : typeof value === 'number' && Number.isFinite(value) ? String(value)
            : typeof value === 'boolean' ? (provider === 'postgres' ? (value ? 'TRUE' : 'FALSE') : (value ? '1' : '0'))
                : "'" + String(value instanceof Date ? value.toISOString() : value).replace(/'/g, "''") + "'";
    const selectLimit = provider === 'mssql' ? 'TOP 200 ' : '';
    const where = filter ? ' WHERE ' + quote(filter.column) + ' = ' + literal : '';
    const suffix = provider === 'mssql' ? '' : ' LIMIT 200';
    return 'SELECT ' + selectLimit + '* FROM ' + tableName + where + suffix;
}

export async function openTableGrid(
    context: vscode.ExtensionContext,
    selectedConfig: NamedSqlConfig,
    tableName: string,
    initialFilter?: { column: string; value: unknown }
) {
    const dbLabel = selectedConfig.name || selectedConfig.database || 'SQL Server';
    const defaultQuery = buildDefaultGridQuery(selectedConfig, tableName, initialFilter);
    let lastExecutedQuery: string | undefined;
    let activeGridRequest: { cancel(): void } | undefined;
    const displayLabels = await loadDisplayLabels(selectedConfig);
    await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: `Đang tải ${tableName} (${dbLabel})...`,
            cancellable: false
        },
        async () => {
            try {
                const [{ rows, fromCache, timestamp }, primaryKeys, schemas, tableNames] = await Promise.all([
                    fetchTableData(
                        selectedConfig,
                        tableName,
                        Boolean(initialFilter),
                        initialFilter
                    ),
                    fetchPrimaryKeys(selectedConfig, tableName),
                    fetchTableSchema(selectedConfig, tableName),
                    getCachedOrLiveTables(context, selectedConfig)
                ]);

                const panel = vscode.window.createWebviewPanel(
                    'sqlDataGrid',
                    `[${dbLabel}] ${tableName}`,
                    initialFilter ? vscode.ViewColumn.Beside : vscode.ViewColumn.One,
                    {
                        enableScripts: true,
                        // Giữ nguyên DOM, selection và pending edits khi mở Virtual Join
                        // hoặc chuyển sang tab khác rồi quay lại Grid hiện tại.
                        retainContextWhenHidden: true,
                        localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'wwwroot')]
                    }
                );

                const renderTable = async (
                    dataRows: any[],
                    isCached: boolean,
                    ts: number
                ) => {
                    const hydratedLabels = await hydrateVirtualJoins(
                        selectedConfig,
                        displayLabels,
                        tableName,
                        dataRows
                    );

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
                        tableName,
                        undefined,
                        undefined,
                        'table',
                        hydratedLabels
                    );
                };

                await renderTable(rows, fromCache, timestamp);

                panel.webview.onDidReceiveMessage(
                    async message => {
                        if (message.command === 'refresh') {
                            try {
                                const fresh = await fetchTableData(
                                    selectedConfig,
                                    tableName,
                                    true,
                                    initialFilter
                                );
                                await renderTable(fresh.rows, fresh.fromCache, fresh.timestamp);
                                postWebviewToast(panel, 'info', `Đã làm mới dữ liệu bảng ${tableName}`);
                            } catch (err: any) {
                                postWebviewToast(panel, 'error', `Lỗi làm mới: ${err.message}`);
                            }
                        } else if (message.command === 'addSqlSchedule') {
                            await openSqlScheduleConfig(context, undefined, { sql: typeof message.query === 'string' ? message.query : defaultQuery, connectionKey: getConnectionKey(selectedConfig), name: `Schedule - ${tableName}` });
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
                                await panel.webview.postMessage({
                                    command: 'resultSetCommitted',
                                    resultSetIndex: 0
                                });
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
                                if (message.noCache === true) {
                                    invalidateTableCache(
                                        selectedConfig,
                                        detectedTable || tableName
                                    );
                                }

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

                                void addQueryHistory({
                                    sql: queryText,
                                    connection: selectedConfig.name || selectedConfig.server,
                                    database: selectedConfig.database,
                                    timestamp: Date.now(),
                                    status: 'success',
                                    rowCount: queryResult.rows.length
                                });

                                const hasSelectResult =
                                    analyzeSqlBatch(queryText).resultStatements.length > 0;
                                if (
                                    queryResult.rows.length === 0 &&
                                    !hasSelectResult
                                ) {
                                    const affected = queryResult.rowsAffected;
                                    postWebviewToast(
                                        panel,
                                        'success',
                                        `Thực thi thành công (${affected} dòng bị ảnh hưởng). Grid giữ nguyên; hãy chạy lại SELECT để tải dữ liệu mới.`
                                    );
                                    return;
                                }

                                // Chỉ cập nhật khi truy vấn trả về Result Set.
                                lastExecutedQuery = queryText;
                                const displayRows = queryResult.rows;
                                const editableSource =
                                    extractEditableTableSource(queryText);
                                const resultColumns =
                                    queryResult.columns ??
                                    (displayRows[0]
                                        ? Object.keys(displayRows[0])
                                        : []);
                                const normalizedColumns = new Set(
                                    resultColumns.map(column =>
                                        column.toLowerCase()
                                    )
                                );
                                const queryCanEdit = Boolean(
                                    editableSource &&
                                    normalizeTableName(editableSource) ===
                                        normalizeTableName(tableName) &&
                                    detectedPks.length > 0 &&
                                    detectedPks.every(key =>
                                        normalizedColumns.has(
                                            key.toLowerCase()
                                        )
                                    )
                                );
                                const hydratedLabels =
                                    await hydrateVirtualJoins(
                                        selectedConfig,
                                        displayLabels,
                                        targetTable,
                                        displayRows
                                    );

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
                                    !queryCanEdit,
                                    tableNames,
                                    targetTable,
                                    queryResult,
                                    undefined,
                                    'query',
                                    hydratedLabels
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
                        } else if (message.command === 'saveSqlFile') {
                            const sql = typeof message.sql === 'string'
                                ? message.sql
                                : '';
                            if (!sql.trim()) {
                                postWebviewToast(panel, 'warning', 'SQL đang trống, không có nội dung để lưu.');
                                return;
                            }

                            try {
                                const target = await vscode.window.showSaveDialog({
                                    defaultUri: vscode.Uri.file('query.sql'),
                                    filters: { 'SQL Files': ['sql'] },
                                    saveLabel: 'Lưu SQL'
                                });
                                if (!target) {
                                    return;
                                }

                                const fileUri = target.fsPath.toLowerCase().endsWith('.sql')
                                    ? target
                                    : vscode.Uri.file(target.fsPath + '.sql');
                                await vscode.workspace.fs.writeFile(
                                    fileUri,
                                    Buffer.from(sql, 'utf8')
                                );
                                await vscode.commands.executeCommand('sql-table-reader.refreshFiles');
                                vscode.window.showInformationMessage(
                                    `Đã lưu file SQL: ${fileUri.fsPath}`
                                );
                            } catch (error: any) {
                                postWebviewToast(
                                    panel,
                                    'error',
                                    `Không thể lưu file SQL: ${error?.message ?? String(error)}`
                                );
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
                        } else if (message.command === 'openVirtualJoin') {
                            const targetDatabase =
                                typeof message.database === 'string'
                                    ? message.database.trim()
                                    : '';
                            const targetConnection = typeof message.targetConnection === 'string'
                                ? message.targetConnection.trim() : '';
                            const targetTable =
                                typeof message.table === 'string'
                                    ? message.table.trim()
                                    : '';
                            const targetColumn =
                                typeof message.column === 'string'
                                    ? message.column.trim()
                                    : '';
                            const targetValue =
                                message.value === null ||
                                message.value === undefined
                                    ? undefined
                                    : String(message.value);

                            if (
                                !targetTable ||
                                !targetColumn ||
                                targetValue === undefined
                            ) {
                                postWebviewToast(
                                    panel,
                                    'error',
                                    'Thông tin join ảo không hợp lệ.'
                                );
                                return;
                            }

                            const targetConfig = await resolveVirtualJoinTargetConfig(selectedConfig, targetConnection, targetDatabase || undefined);
                            await openTableGrid(
                                context,
                                targetConfig,
                                targetTable,
                                { column: targetColumn, value: targetValue }
                            );
                        } else if (message.command === 'editColumnLabel') {
                            const column =
                                typeof message.column === 'string'
                                    ? message.column.trim()
                                    : '';
                            const sourceTable =
                                typeof message.table === 'string'
                                    ? message.table.trim()
                                    : '';
                            if (!column || !sourceTable) {
                                return;
                            }

                            const label = await promptColumnDisplayLabel(
                                selectedConfig,
                                sourceTable,
                                column
                            );
                            if (label !== undefined) {
                                await panel.webview.postMessage({
                                    command: 'columnLabelUpdated',
                                    table: sourceTable,
                                    column,
                                    label
                                });
                            }
                        } else if (message.command === 'editColumnOptions') {
                            const column =
                                typeof message.column === 'string' ? message.column.trim() : '';
                            const sourceTable =
                                typeof message.table === 'string' ? message.table.trim() : '';
                            if (!column || !sourceTable) return;
                            try {
                                const configured = await promptColumnValueOptions(
                                    selectedConfig,
                                    sourceTable,
                                    column
                                );
                                if (configured) {
                                    await panel.webview.postMessage({
                                        command: 'columnOptionsUpdated',
                                        table: sourceTable,
                                        column,
                                        ...configured
                                    });
                                }
                            } catch (error) {
                                postWebviewToast(
                                    panel,
                                    'error',
                                    'Không thể lưu danh sách Key - Value: ' +
                                        (error instanceof Error ? error.message : String(error))
                                );
                            }
                        } else if (message.command === 'editValueLabel') {
                            const column =
                                typeof message.column === 'string'
                                    ? message.column.trim()
                                    : '';
                            const sourceTable =
                                typeof message.table === 'string'
                                    ? message.table.trim()
                                    : '';
                            const value =
                                message.value === null ||
                                message.value === undefined
                                    ? undefined
                                    : String(message.value);
                            if (!column || !sourceTable || value === undefined) {
                                return;
                            }

                            try {
                                const label = await promptValueDisplayLabel(
                                    selectedConfig,
                                    sourceTable,
                                    column,
                                    value
                                );
                                if (label !== undefined) {
                                    await panel.webview.postMessage({
                                        command: 'valueLabelUpdated',
                                        table: sourceTable,
                                        column,
                                        value,
                                        label
                                    });
                                }
                            } catch (error) {
                                postWebviewToast(
                                    panel,
                                    'error',
                                    `Không thể lưu nhãn giá trị: ${
                                        error instanceof Error
                                            ? error.message
                                            : String(error)
                                    }`
                                );
                            }
                        } else if (message.command === 'editGlobalValueLabel') {
                            const value = message.value === null || message.value === undefined
                                ? undefined
                                : String(message.value);
                            if (value === undefined) return;
                            try {
                                const label = await promptGlobalValueDisplayLabel(value);
                                if (label !== undefined) {
                                    await panel.webview.postMessage({
                                        command: 'globalValueLabelUpdated',
                                        value,
                                        label
                                    });
                                }
                            } catch (error) {
                                postWebviewToast(panel, 'error', 'Không thể lưu nhãn chung: ' + (error instanceof Error ? error.message : String(error)));
                            }
                        } else if (message.command === 'reloadVirtualJoin') {
                            const column =
                                typeof message.column === 'string'
                                    ? message.column.trim()
                                    : '';
                            const sourceTable =
                                typeof message.table === 'string'
                                    ? message.table.trim()
                                    : '';
                            const values: unknown[] =
                                Array.isArray(message.values)
                                    ? message.values
                                    : [];
                            if (!column || !sourceTable) {
                                return;
                            }

                            const rows = values.map(value => ({
                                [column]: value
                            }));
                            const hydrated = await hydrateVirtualJoins(
                                selectedConfig,
                                await loadDisplayLabels(selectedConfig),
                                sourceTable,
                                rows,
                                { forceReloadColumn: column }
                            );
                            const resolved = resolveDisplayLabels(
                                hydrated,
                                sourceTable
                            ).columns[column.toLowerCase()]?.resolvedValues ?? {};

                            await panel.webview.postMessage({
                                command: 'virtualJoinReloaded',
                                table: sourceTable,
                                column,
                                resolved
                            });
                            postWebviewToast(
                                panel,
                                'success',
                                `Đã tải lại cache join ảo cho ${column}.`
                            );
                        } else if (message.command === 'configureVirtualJoin') {
                            const column =
                                typeof message.column === 'string'
                                    ? message.column.trim()
                                    : '';
                            const sourceTable =
                                typeof message.table === 'string'
                                    ? message.table.trim()
                                    : '';
                            const values = Array.isArray(message.values)
                                ? message.values
                                : [];
                            if (!column || !sourceTable) {
                                return;
                            }

                            try {
                                const configured =
                                    await configureVirtualJoin(
                                        selectedConfig,
                                        sourceTable,
                                        column,
                                        values
                                    );
                                if (configured) {
                                    await panel.webview.postMessage({
                                        command: 'virtualJoinConfigured',
                                        table: sourceTable,
                                        column,
                                        ...configured
                                    });
                                }
                            } catch (error) {
                                postWebviewToast(
                                    panel,
                                    'error',
                                    `Không thể cấu hình join ảo: ${
                                        error instanceof Error
                                            ? error.message
                                            : String(error)
                                    }`
                                );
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
