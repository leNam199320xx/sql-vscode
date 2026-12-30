
import * as vscode from 'vscode';
import type { ColumnSchema } from '../../sqlService';

import {
    postWebviewToast
} from '../gridHelpers';

import {
    QueryEditorRunner
} from './queryEditorRunner';

import {
    ResultSetSaveHandler
} from './resultSetSaveHandler';

import {
    QueryExportHandler
} from './queryExportHandler';

export interface QueryMessageHandlerOptions {
    panel: vscode.WebviewPanel;
    subscriptions: {
        push(disposable: vscode.Disposable): number;
    };
    runner: QueryEditorRunner;
    saveHandler: ResultSetSaveHandler;
    exportHandler: QueryExportHandler;
    saveSqlFile: (sql: string) => Promise<void>;
    createTableScript: (schema: string, table: string) => Promise<string>;
    getTableSchemas: (
        tableNames: string[]
    ) => Promise<Record<string, ColumnSchema[]>>;
    openVirtualJoin: (target: {
        database: string;
        table: string;
        column: string;
        value: string;
    }) => Promise<void>;
    configureVirtualJoin: (target: {
        table: string;
        column: string;
        values: unknown[];
    }) => Promise<
        | {
            virtualJoin: {
                table: string;
                database?: string;
                column?: string;
                displayColumn?: string;
            };
            resolved: Record<string, string>;
        }
        | undefined
    >;
    editColumnLabel: (target: {
        table: string;
        column: string;
    }) => Promise<string | undefined>;
    editGlobalValueLabel: (value: string) => Promise<string | undefined>;
    editColumnOptions: (target: {
        table: string;
        column: string;
    }) => Promise<{ options: Array<{ value: string | number | boolean; label: string }>; allowNull: boolean } | undefined>;
    editValueLabel: (target: {
        table: string;
        column: string;
        value: string;
    }) => Promise<string | undefined>;
    reloadVirtualJoin: (target: {
        table: string;
        column: string;
        values: unknown[];
    }) => Promise<Record<string, string>>;
}

export class QueryMessageHandler {
    private readonly panel: vscode.WebviewPanel;
    private readonly subscriptions: QueryMessageHandlerOptions['subscriptions'];
    private readonly runner: QueryEditorRunner;
    private readonly saveHandler: ResultSetSaveHandler;
    private readonly exportHandler: QueryExportHandler;
    private readonly saveSqlFile: (sql: string) => Promise<void>;
    private readonly createTableScript: (schema: string, table: string) => Promise<string>;
    private readonly getTableSchemas: (
        tableNames: string[]
    ) => Promise<Record<string, ColumnSchema[]>>;
    private readonly openVirtualJoin: QueryMessageHandlerOptions['openVirtualJoin'];
    private readonly configureVirtualJoin: QueryMessageHandlerOptions['configureVirtualJoin'];
    private readonly editColumnLabel: QueryMessageHandlerOptions['editColumnLabel'];
    private readonly editValueLabel: QueryMessageHandlerOptions['editValueLabel'];
    private readonly editGlobalValueLabel: QueryMessageHandlerOptions['editGlobalValueLabel'];
    private readonly editColumnOptions: QueryMessageHandlerOptions['editColumnOptions'];
    private readonly reloadVirtualJoin: QueryMessageHandlerOptions['reloadVirtualJoin'];

    constructor(options: QueryMessageHandlerOptions) {
        this.panel = options.panel;
        this.subscriptions = options.subscriptions;
        this.runner = options.runner;
        this.saveHandler = options.saveHandler;
        this.exportHandler = options.exportHandler;
        this.saveSqlFile = options.saveSqlFile;
        this.createTableScript = options.createTableScript;
        this.getTableSchemas = options.getTableSchemas;
        this.openVirtualJoin = options.openVirtualJoin;
        this.configureVirtualJoin = options.configureVirtualJoin;
        this.editColumnLabel = options.editColumnLabel;
        this.editValueLabel = options.editValueLabel;
        this.editGlobalValueLabel = options.editGlobalValueLabel;
        this.editColumnOptions = options.editColumnOptions;
        this.reloadVirtualJoin = options.reloadVirtualJoin;
    }

    register(): vscode.Disposable {
        const disposable = this.panel.webview.onDidReceiveMessage(
            async (message: any) => {

                console.log('[SQL Metadata] Incoming message:', message?.command);

                if (!message || typeof message !== 'object') {
                    return;
                }

                switch (message.command) {
                    case 'runCustomSql': {
                        if (typeof message.query !== 'string') {
                            postWebviewToast(
                                this.panel,
                                'error',
                                'Câu SQL không hợp lệ.'
                            );

                            return;
                        }

                        const requestedPage = Number(message.page);
                        const page = Number.isFinite(requestedPage) &&
                            requestedPage > 0
                            ? Math.floor(requestedPage)
                            : 1;

                        await this.runner.run(
                            message.query,
                            page,
                            message.noCache === true
                        );

                        break;
                    }

                    case 'saveSqlFile': {
                        if (typeof message.sql !== 'string' || !message.sql.trim()) {
                            postWebviewToast(this.panel, 'warning', 'Không có nội dung SQL để lưu.');
                            break;
                        }
                        try {
                            await this.saveSqlFile(message.sql);
                        } catch (error) {
                            postWebviewToast(
                                this.panel,
                                'error',
                                'Không thể lưu file SQL: ' +
                                    (error instanceof Error ? error.message : String(error))
                            );
                        }
                        break;
                    }

                    case 'getCreateTableScript': {
                        try {
                            const script = await this.createTableScript(
                                String(message.schema || 'dbo'),
                                String(message.table || '')
                            );
                            this.panel.webview.postMessage({ command: 'createTableScript', script });
                        } catch (error: unknown) {
                            this.panel.webview.postMessage({
                                command: 'createTableScriptError',
                                error: error instanceof Error ? error.message : String(error)
                            });
                        }

                        break;
                    }

                    case 'cancelQuery': {
                        if (!this.runner.cancel()) {
                            postWebviewToast(
                                this.panel,
                                'info',
                                'Không có truy vấn nào đang chạy.'
                            );
                        }

                        break;
                    }

                    case 'exportData': {
                        try {
                            await this.exportHandler.exportGrid(message);
                        } catch (error: unknown) {
                            const errorMessage = error instanceof Error
                                ? error.message
                                : String(error);

                            postWebviewToast(
                                this.panel,
                                'error',
                                `Không thể Export Grid: ${errorMessage}`
                            );
                        }

                        break;
                    }

                    case 'exportFullQuery': {
                        await this.exportHandler.exportFullResult(message);
                        break;
                    }

                    case 'saveAll': {
                        try {
                            await this.saveHandler.save(message);
                        } catch (error: unknown) {
                            const errorMessage = error instanceof Error
                                ? error.message
                                : String(error);

                            postWebviewToast(
                                this.panel,
                                'error',
                                `Lỗi lưu dữ liệu: ${errorMessage}`
                            );
                        }

                        break;
                    }

                    case 'openVirtualJoin': {
                        const database =
                            typeof message.database === 'string'
                                ? message.database.trim()
                                : '';
                        const table =
                            typeof message.table === 'string'
                                ? message.table.trim()
                                : '';
                        const column =
                            typeof message.column === 'string'
                                ? message.column.trim()
                                : '';
                        const value =
                            message.value === null ||
                            message.value === undefined
                                ? undefined
                                : String(message.value);

                        if (!table || !column || value === undefined) {
                            postWebviewToast(
                                this.panel,
                                'error',
                                'Thông tin join ảo không hợp lệ.'
                            );
                            break;
                        }

                        await this.openVirtualJoin({
                            database,
                            table,
                            column,
                            value
                        });
                        break;
                    }

                    case 'editColumnLabel': {
                        const table =
                            typeof message.table === 'string'
                                ? message.table.trim()
                                : '';
                        const column =
                            typeof message.column === 'string'
                                ? message.column.trim()
                                : '';
                        if (!table || !column) {
                            break;
                        }

                        const label = await this.editColumnLabel({
                            table,
                            column
                        });
                        if (label !== undefined) {
                            await this.panel.webview.postMessage({
                                command: 'columnLabelUpdated',
                                table,
                                column,
                                label
                            });
                        }
                        break;
                    }

                    case 'editValueLabel': {
                        const table =
                            typeof message.table === 'string'
                                ? message.table.trim()
                                : '';
                        const column =
                            typeof message.column === 'string'
                                ? message.column.trim()
                                : '';
                        const value =
                            message.value === null ||
                            message.value === undefined
                                ? undefined
                                : String(message.value);
                        if (!table || !column || value === undefined) {
                            break;
                        }

                        try {
                            const label = await this.editValueLabel({
                                table,
                                column,
                                value
                            });
                            if (label !== undefined) {
                                await this.panel.webview.postMessage({
                                    command: 'valueLabelUpdated',
                                    table,
                                    column,
                                    value,
                                    label
                                });
                            }
                        } catch (error) {
                            postWebviewToast(
                                this.panel,
                                'error',
                                `Không thể lưu nhãn giá trị: ${
                                    error instanceof Error
                                        ? error.message
                                        : String(error)
                                }`
                            );
                        }
                        break;
                    }

                    case 'editColumnOptions': {
                        const table = typeof message.table === 'string' ? message.table.trim() : '';
                        const column = typeof message.column === 'string' ? message.column.trim() : '';
                        if (!table || !column) break;
                        try {
                            const configured = await this.editColumnOptions({ table, column });
                            if (configured) {
                                await this.panel.webview.postMessage({
                                    command: 'columnOptionsUpdated',
                                    table,
                                    column,
                                    ...configured
                                });
                            }
                        } catch (error) {
                            postWebviewToast(
                                this.panel,
                                'error',
                                'Không thể lưu danh sách Key - Value: ' +
                                    (error instanceof Error ? error.message : String(error))
                            );
                        }
                        break;
                    }

                    case 'editGlobalValueLabel': {
                        const value = message.value === null || message.value === undefined
                            ? undefined
                            : String(message.value);
                        if (value === undefined) break;
                        try {
                            const label = await this.editGlobalValueLabel(value);
                            if (label !== undefined) {
                                await this.panel.webview.postMessage({
                                    command: 'globalValueLabelUpdated',
                                    value,
                                    label
                                });
                            }
                        } catch (error) {
                            postWebviewToast(
                                this.panel,
                                'error',
                                'Không thể lưu nhãn chung: ' + (error instanceof Error ? error.message : String(error))
                            );
                        }
                        break;
                    }

                    case 'reloadVirtualJoin': {
                        const table =
                            typeof message.table === 'string'
                                ? message.table.trim()
                                : '';
                        const column =
                            typeof message.column === 'string'
                                ? message.column.trim()
                                : '';
                        const values = Array.isArray(message.values)
                            ? message.values
                            : [];
                        if (!table || !column) {
                            break;
                        }

                        try {
                            const resolved = await this.reloadVirtualJoin({
                                table,
                                column,
                                values
                            });
                            await this.panel.webview.postMessage({
                                command: 'virtualJoinReloaded',
                                table,
                                column,
                                resolved
                            });
                            postWebviewToast(
                                this.panel,
                                'success',
                                `Đã tải lại cache join ảo cho ${column}.`
                            );
                        } catch (error) {
                            postWebviewToast(
                                this.panel,
                                'error',
                                `Không thể tải lại join ảo: ${
                                    error instanceof Error
                                        ? error.message
                                        : String(error)
                                }`
                            );
                        }
                        break;
                    }

                    case 'configureVirtualJoin': {
                        const table =
                            typeof message.table === 'string'
                                ? message.table.trim()
                                : '';
                        const column =
                            typeof message.column === 'string'
                                ? message.column.trim()
                                : '';
                        const values = Array.isArray(message.values)
                            ? message.values
                            : [];
                        if (!table || !column) {
                            break;
                        }

                        try {
                            const configured =
                                await this.configureVirtualJoin({
                                    table,
                                    column,
                                    values
                                });
                            if (configured) {
                                await this.panel.webview.postMessage({
                                    command: 'virtualJoinConfigured',
                                    table,
                                    column,
                                    ...configured
                                });
                            }
                        } catch (error) {
                            postWebviewToast(
                                this.panel,
                                'error',
                                `Không thể cấu hình join ảo: ${
                                    error instanceof Error
                                        ? error.message
                                        : String(error)
                                }`
                            );
                        }
                        break;
                    }

                    case 'getSqlTableMetadata': {
                        const payload = message as {
                            requestId?: string;
                            tables?: unknown;
                        };

                        const requestId =
                            typeof payload.requestId === 'string'
                                ? payload.requestId
                                : '';

                        const requestedTables = Array.isArray(payload.tables)
                            ? [
                                ...new Set(
                                    payload.tables
                                        .filter(
                                            (name): name is string =>
                                                typeof name === 'string' &&
                                                name.trim().length > 0
                                        )
                                        .map(name => name.trim())
                                )
                            ].slice(0, 20)
                            : [];

                        console.log('[SQL Metadata] 1. Request received:', {
                            requestId,
                            requestedTables
                        });

                        try {
                            console.log('[SQL Metadata] 2. Calling getTableSchemas');

                            const metadata = await this.getTableSchemas(
                                requestedTables
                            );

                            console.log('[SQL Metadata] 3. Metadata fetched:', {
                                tables: Object.keys(metadata),
                                columnCounts: Object.fromEntries(
                                    Object.entries(metadata).map(([table, schema]) => [
                                        table,
                                        schema.length
                                    ])
                                )
                            });

                            const sent = await this.panel.webview.postMessage({
                                command: 'sqlTableMetadataResult',
                                requestId,
                                metadata
                            });

                            console.log('[SQL Metadata] 4. Response posted:', sent);

                        } catch (error: unknown) {
                            const errorMessage = error instanceof Error
                                ? error.message
                                : String(error);

                            console.error('[SQL Metadata] ERROR:', errorMessage);

                            await this.panel.webview.postMessage({
                                command: 'sqlTableMetadataResult',
                                requestId,
                                metadata: {},
                                error: errorMessage
                            });
                        }

                        break;
                    }

                    default:
                        break;
                }
            },
            undefined,
            this.subscriptions as vscode.Disposable[]
        );

        return disposable;
    }
}
