
import * as vscode from 'vscode';

/**
 * Quản lý giao tiếp giữa Extension Host và Query Editor Webview.
 *
 * Không tự định nghĩa message contract mới.
 * Các message phải tuân theo giao thức Webview hiện tại.
 */
export class QueryWebview {
    constructor(
        private readonly panel: vscode.WebviewPanel
    ) {}

    /**
     * Gửi message đến Webview.
     */
    async postMessage(
        message: Record<string, unknown>
    ): Promise<boolean> {
        try {
            return await this.panel.webview.postMessage(message);
        } catch (error) {
            console.error(
                '[QueryWebview] Failed to post message:',
                error
            );

            return false;
        }
    }

    /**
     * Thông báo Result Set đã được Refresh.
     *
     * Giữ nguyên command và payload contract hiện tại.
     */
    async postResultSetRefreshed(
        resultSetIndex: number,
        result: unknown
    ): Promise<boolean> {
        return this.postMessage({
            command: 'resultSetRefreshed',
            resultSetIndex,
            result
        });
    }

    /**
     * Thông báo SQL đã commit thành công.
     *
     * Dùng khi transaction đã commit nhưng không thể
     * refresh Grid sau đó.
     */
    async postResultSetCommitted(
        resultSetIndex: number
    ): Promise<boolean> {
        return this.postMessage({
            command: 'resultSetCommitted',
            resultSetIndex
        });
    }
}
