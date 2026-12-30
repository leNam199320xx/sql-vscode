import * as vscode from 'vscode';
import { postWebviewToast } from '../gridHelpers';
import type { QueryMessageHandlerOptions } from './queryMessageHandlerTypes';

export class QueryMessageQueryActions {
    private readonly panel: vscode.WebviewPanel;
    private readonly runner: QueryMessageHandlerOptions['runner'];
    private readonly saveHandler: QueryMessageHandlerOptions['saveHandler'];
    private readonly exportHandler: QueryMessageHandlerOptions['exportHandler'];
    private readonly saveSqlFile: QueryMessageHandlerOptions['saveSqlFile'];
    private readonly createTableScript: QueryMessageHandlerOptions['createTableScript'];

    constructor(options: QueryMessageHandlerOptions) {
        this.panel = options.panel;
        this.runner = options.runner;
        this.saveHandler = options.saveHandler;
        this.exportHandler = options.exportHandler;
        this.saveSqlFile = options.saveSqlFile;
        this.createTableScript = options.createTableScript;
    }

    async handle(command: string, message: any): Promise<boolean> {
        switch (command) {
        case 'runCustomSql': {
                        if (typeof message.query !== 'string') {
                            postWebviewToast(
                                this.panel,
                                'error',
                                'Câu SQL không hợp lệ.'
                            );

                            return true;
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

            default: return false;
        }
        return true;
    }
}
