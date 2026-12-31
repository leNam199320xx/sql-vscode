import * as vscode from 'vscode';
import { postWebviewToast } from '../gridHelpers';
import type { QueryMessageHandlerOptions } from './queryMessageHandlerTypes';

export class QueryMessageLabelActions {
    private readonly panel: vscode.WebviewPanel;
    private readonly openVirtualJoin: QueryMessageHandlerOptions['openVirtualJoin'];
    private readonly configureVirtualJoin: QueryMessageHandlerOptions['configureVirtualJoin'];
    private readonly editColumnLabel: QueryMessageHandlerOptions['editColumnLabel'];
    private readonly editValueLabel: QueryMessageHandlerOptions['editValueLabel'];
    private readonly editGlobalValueLabel: QueryMessageHandlerOptions['editGlobalValueLabel'];
    private readonly editColumnOptions: QueryMessageHandlerOptions['editColumnOptions'];
    private readonly reloadVirtualJoin: QueryMessageHandlerOptions['reloadVirtualJoin'];

    constructor(options: QueryMessageHandlerOptions) {
        this.panel = options.panel;
        this.openVirtualJoin = options.openVirtualJoin;
        this.configureVirtualJoin = options.configureVirtualJoin;
        this.editColumnLabel = options.editColumnLabel;
        this.editValueLabel = options.editValueLabel;
        this.editGlobalValueLabel = options.editGlobalValueLabel;
        this.editColumnOptions = options.editColumnOptions;
        this.reloadVirtualJoin = options.reloadVirtualJoin;
    }

    async handle(command: string, message: any): Promise<boolean> {
        switch (command) {
        case 'openVirtualJoin': {
                        const database =
                            typeof message.database === 'string'
                                ? message.database.trim()
                                : '';
                        const targetConnection = typeof message.targetConnection === 'string'
                            ? message.targetConnection.trim() : '';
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
                            targetConnection,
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

            default: return false;
        }
        return true;
    }
}
