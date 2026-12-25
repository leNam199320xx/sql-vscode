
import * as vscode from 'vscode';

import {
    handleExportMessage,
    postWebviewToast
} from '../gridHelpers';

import {
    QueryExport
} from './queryExport';

export interface QueryExportHandlerOptions {
    panel: vscode.WebviewPanel;
    queryExport: QueryExport;
    dbLabel: string;
}

export class QueryExportHandler {
    private readonly panel: vscode.WebviewPanel;
    private readonly queryExport: QueryExport;
    private readonly dbLabel: string;

    constructor(options: QueryExportHandlerOptions) {
        this.panel = options.panel;
        this.queryExport = options.queryExport;
        this.dbLabel = options.dbLabel;
    }

    /**
     * Grid Export sử dụng snapshot do Webview gửi lên.
     * Không thực thi lại SQL.
     */
    async exportGrid(message: any): Promise<void> {
        await handleExportMessage(
            this.panel,
            message,
            `${this.dbLabel}_query_result`
        );
    }

    /**
     * Full Result Export chạy lại SELECT tương ứng
     * với Result Set đang được chọn.
     */
    async exportFullResult(message: any): Promise<void> {
        try {
            const resultSetIndex = Number(
                message.resultSetIndex
            );

            await this.queryExport.exportFullResult({
                resultSetIndex,
                format: message.format
            });

        } catch (error: unknown) {
            const errorMessage = error instanceof Error
                ? error.message
                : String(error);

            postWebviewToast(
                this.panel,
                'error',
                `Không thể Export Result: ${errorMessage}`
            );
        }
    }
}
