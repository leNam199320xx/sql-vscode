
import * as vscode from 'vscode';

import type {
    NamedSqlConfig,
    ColumnSchema
} from '../sqlService';

import {
    getCachedOrLiveTables,
    getCachedOrLiveTableSchema
} from './gridHelpers';

import {
    exportFullQueryToFile
} from '../export/fullExportController';

import {
    QueryEditorSession
} from './queryEditor/queryEditorSession';

import {
    QueryExecution
} from './queryEditor/queryExecution';

import {
    QueryEditorView
} from './queryEditor/queryEditorView';

import {
    QueryEditorRunner
} from './queryEditor/queryEditorRunner';

import {
    ResultSetRefresh
} from './queryEditor/resultSetRefresh';

import {
    ResultSetCrud
} from './queryEditor/resultSetCrud';

import {
    ResultSetSaveHandler
} from './queryEditor/resultSetSaveHandler';

import {
    QueryExport
} from './queryEditor/queryExport';

import {
    QueryExportHandler
} from './queryEditor/queryExportHandler';

import {
    QueryWebview
} from './queryEditor/queryWebview';

import {
    QueryMessageHandler
} from './queryEditor/queryMessageHandler';
import { getCreateTableScript } from '../database/createTableScript';
import {
    loadDisplayLabels,
    promptColumnDisplayLabel,
    promptValueDisplayLabel,
    promptGlobalValueDisplayLabel,
    promptColumnValueOptions,
    resolveDisplayLabels
} from '../database/displayLabels';
import { openTableGrid } from './tableGridPanel';
import { hydrateVirtualJoins } from '../database/virtualJoins';
import { configureVirtualJoin } from '../database/virtualJoinWizard';
import { withDatabase } from '../database/connectionPool';


export async function openCustomQueryEditor(
    context: vscode.ExtensionContext,
    selectedConfig: NamedSqlConfig,
    initialQuery?: string,
    autoExecute: boolean = false
): Promise<void> {
    // ---------------------------------------------------------
    // 1. Chuẩn bị thông tin ban đầu
    // ---------------------------------------------------------

    const dbLabel =
        selectedConfig.name ||
        selectedConfig.database ||
        'SQL Server';

    const defaultSql = initialQuery !== undefined
        ? initialQuery
        : `-- Truy vấn trên database [${selectedConfig.database}]
SELECT TOP 100 * FROM INFORMATION_SCHEMA.TABLES`;

    const tableNames = await getCachedOrLiveTables(
        context,
        selectedConfig
    );
    const displayLabels = await loadDisplayLabels(selectedConfig);

    // ---------------------------------------------------------
    // 2. Khởi tạo Webview Panel
    // ---------------------------------------------------------

    const panel = vscode.window.createWebviewPanel(
        'sqlCustomQuery',
        `[${dbLabel}] SQL Query`,
        vscode.ViewColumn.One,
        {
            enableScripts: true,
            localResourceRoots: [
                vscode.Uri.joinPath(
                    context.extensionUri,
                    'wwwroot'
                )
            ]
        }
    );

    const webview = new QueryWebview(panel);

    // ---------------------------------------------------------
    // 3. Khởi tạo Session và Execution
    // ---------------------------------------------------------

    const session = new QueryEditorSession();

    const execution = new QueryExecution(
        selectedConfig,
        session
    );

    // ---------------------------------------------------------
    // 4. Khởi tạo View
    // ---------------------------------------------------------

    const view = new QueryEditorView({
        panel,
        extensionUri: context.extensionUri,
        dbLabel,
        tableNames,
        displayLabels
    });

    // ---------------------------------------------------------
    // 5. Khởi tạo SQL Runner
    // ---------------------------------------------------------

    const runner = new QueryEditorRunner({
        panel,
        session,
        execution,
        view,
        config: selectedConfig,
        displayLabels
    });

    // ---------------------------------------------------------
    // 6. Khởi tạo Result Set Refresh và CRUD
    // ---------------------------------------------------------

    const resultSetRefresh = new ResultSetRefresh({
        config: selectedConfig,
        session
    });

    const crud = new ResultSetCrud(
        selectedConfig,
        session,
        (
            resultSetIndex,
            generation
        ) => resultSetRefresh.refresh(
            resultSetIndex,
            generation
        )
    );

    const saveHandler = new ResultSetSaveHandler({
        panel,
        session,
        crud,
        webview
    });

    // ---------------------------------------------------------
    // 7. Khởi tạo Full Result Export
    // ---------------------------------------------------------

    const queryExport = new QueryExport(
        selectedConfig,
        session,

        // Grid Export được xử lý riêng bởi Webview snapshot.
        async () => {
            throw new Error(
                'Grid Export phải sử dụng Webview snapshot.'
            );
        },

        async (
            config,
            query,
            resultSet,
            request
        ) => {
            const resultName =
                resultSet.name ||
                `Result_${request.resultSetIndex + 1}`;

            const safeResultName = resultName.replace(
                /[^a-zA-Z0-9_-]/g,
                '_'
            );

            await exportFullQueryToFile(
                panel,
                config,
                query,
                request.format,
                `${dbLabel}_${safeResultName}`
            );
        }
    );

    const exportHandler = new QueryExportHandler({
        panel,
        queryExport,
        dbLabel
    });

    // ---------------------------------------------------------
    // 8. Đăng ký Webview Message Handler
    // ---------------------------------------------------------

    const messageHandler = new QueryMessageHandler({
        panel,
        subscriptions: context.subscriptions,
        runner,
        saveHandler,
        exportHandler,
        saveSqlFile: async sql => {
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
        },
        openVirtualJoin: async target => {
            const targetConfig = target.database
                ? await withDatabase(
                    selectedConfig,
                    target.database
                )
                : selectedConfig;
            await openTableGrid(
                context,
                targetConfig,
                target.table,
                { column: target.column, value: target.value }
            );
        },
        configureVirtualJoin: target =>
            configureVirtualJoin(
                selectedConfig,
                target.table,
                target.column,
                target.values
            ),
        editColumnLabel: target =>
            promptColumnDisplayLabel(
                selectedConfig,
                target.table,
                target.column
            ),
        editGlobalValueLabel: value => promptGlobalValueDisplayLabel(value),
        editColumnOptions: target =>
            promptColumnValueOptions(
                selectedConfig,
                target.table,
                target.column
            ),
        editValueLabel: target =>
            promptValueDisplayLabel(
                selectedConfig,
                target.table,
                target.column,
                target.value
            ),
        reloadVirtualJoin: async target => {
            const rows = target.values.map(value => ({
                [target.column]: value
            }));
            const labels = await loadDisplayLabels(selectedConfig);
            const hydrated = await hydrateVirtualJoins(
                selectedConfig,
                labels,
                target.table,
                rows,
                { forceReloadColumn: target.column }
            );
            return resolveDisplayLabels(
                hydrated,
                target.table
            ).columns[target.column.toLowerCase()]?.resolvedValues ?? {};
        },

        createTableScript: (schema: string, table: string) =>
            getCreateTableScript(selectedConfig, schema, table),

        getTableSchemas: async (
            tableNames: string[]
        ): Promise<Record<string, ColumnSchema[]>> => {
            const metadata: Record<string, ColumnSchema[]> = {};

            const uniqueTableNames = [
                ...new Set(
                    tableNames
                        .map(name => name.trim())
                        .filter(Boolean)
                )
            ];

            await Promise.all(
                uniqueTableNames.map(async (tableName) => {
                    metadata[tableName] =
                        await getCachedOrLiveTableSchema(
                            context,
                            selectedConfig,
                            tableName
                        );
                })
            );

            return metadata;
        }
    });

    messageHandler.register();

    // ---------------------------------------------------------
    // 9. Khởi tạo giao diện
    // ---------------------------------------------------------

    if (autoExecute && defaultSql.trim()) {
        await runner.run(
            defaultSql,
            1
        );
    } else {
        view.renderEmpty(defaultSql);
    }
}
