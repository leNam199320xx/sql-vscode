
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
    createTableScript: (schema: string, table: string) => Promise<string>;
    getTableSchemas: (
        tableNames: string[]
    ) => Promise<Record<string, ColumnSchema[]>>;
}

export class QueryMessageHandler {
    private readonly panel: vscode.WebviewPanel;
    private readonly subscriptions: QueryMessageHandlerOptions['subscriptions'];
    private readonly runner: QueryEditorRunner;
    private readonly saveHandler: ResultSetSaveHandler;
    private readonly exportHandler: QueryExportHandler;
    private readonly createTableScript: (schema: string, table: string) => Promise<string>;
    private readonly getTableSchemas: (
        tableNames: string[]
    ) => Promise<Record<string, ColumnSchema[]>>;

    constructor(options: QueryMessageHandlerOptions) {
        this.panel = options.panel;
        this.subscriptions = options.subscriptions;
        this.runner = options.runner;
        this.saveHandler = options.saveHandler;
        this.exportHandler = options.exportHandler;
        this.createTableScript = options.createTableScript;
        this.getTableSchemas = options.getTableSchemas;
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
                            page
                        );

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
