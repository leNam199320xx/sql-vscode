import * as vscode from 'vscode';
import type { QueryMessageHandlerOptions } from './queryMessageHandlerTypes';

export class QueryMessageMetadataActions {
    private readonly panel: vscode.WebviewPanel;
    private readonly getTableSchemas: QueryMessageHandlerOptions['getTableSchemas'];

    constructor(options: QueryMessageHandlerOptions) {
        this.panel = options.panel;
        this.getTableSchemas = options.getTableSchemas;
    }

    async handle(command: string, message: any): Promise<boolean> {
        switch (command) {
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

            default: return false;
        }
        return true;
    }
}
