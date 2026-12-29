
import * as vscode from 'vscode';

import type {
    ResultSetCrudChanges
} from './resultSetCrud';

import {
    ResultSetCrud
} from './resultSetCrud';

import {
    QueryEditorSession
} from './queryEditorSession';

import {
    QueryWebview
} from './queryWebview';

import {
    postWebviewToast
} from '../gridHelpers';

export interface ResultSetSaveHandlerOptions {
    panel: vscode.WebviewPanel;
    session: QueryEditorSession;
    crud: ResultSetCrud;
    webview: QueryWebview;
}

export class ResultSetSaveHandler {
    private readonly panel: vscode.WebviewPanel;
    private readonly session: QueryEditorSession;
    private readonly crud: ResultSetCrud;
    private readonly webview: QueryWebview;

    constructor(options: ResultSetSaveHandlerOptions) {
        this.panel = options.panel;
        this.session = options.session;
        this.crud = options.crud;
        this.webview = options.webview;
    }

    async save(message: any): Promise<void> {
        const index = Number(message.resultSetIndex);

        if (
            !Number.isInteger(index) ||
            index < 0
        ) {
            throw new Error(
                'Result Set index không hợp lệ.'
            );
        }

        const changes: ResultSetCrudChanges = {
            creates: Array.isArray(message.creates)
                ? message.creates
                : [],

            edits: Array.isArray(message.edits)
                ? message.edits
                : [],

            deletes: Array.isArray(message.deletes)
                ? message.deletes
                : []
        };

        const outcome = await this.crud.save(
            index,
            changes
        );

        if (!outcome.success) {
            const errorMessage = outcome.error instanceof Error
                ? outcome.error.message
                : String(
                    outcome.error ||
                    'Không thể lưu dữ liệu.'
                );

            throw new Error(errorMessage);
        }

        const summary = outcome.summary || {
            inserted: 0,
            updated: 0,
            deleted: 0
        };

        // Transaction đã commit nhưng query đã thay đổi.
        if (outcome.stale) {
            postWebviewToast(
                this.panel,
                'info',
                'Dữ liệu đã được lưu vào database nhưng truy vấn hiện tại đã thay đổi. Không cập nhật Grid cũ.'
            );

            return;
        }

        // Không có thay đổi cần ghi xuống database.
        if (
            summary.inserted === 0 &&
            summary.updated === 0 &&
            summary.deleted === 0
        ) {
            postWebviewToast(
                this.panel,
                'info',
                'Không có thay đổi cần lưu.'
            );

            return;
        }

        if (outcome.refreshSkipped) {
            await this.webview.postResultSetCommitted(index);
            postWebviewToast(
                this.panel,
                'success',
                `Đã lưu ${summary.inserted} dòng thêm, ${summary.updated} dòng sửa, ${summary.deleted} dòng xóa. Grid giữ nguyên; hãy chạy lại SQL để tải dữ liệu mới.`
            );
            return;
        }

        // SQL đã commit nhưng Refresh thất bại.
        if (
            outcome.committed &&
            !outcome.refreshed
        ) {
            await this.webview.postResultSetCommitted(index);

            const refreshMessage =
                outcome.refreshError instanceof Error
                    ? outcome.refreshError.message
                    : 'Không thể tải lại dữ liệu.';

            console.error(
                '[Result Set Refresh]',
                outcome.refreshError
            );

            postWebviewToast(
                this.panel,
                'info',
                `Dữ liệu đã được lưu nhưng Refresh thất bại: ${refreshMessage}. Hãy chạy lại SQL.`
            );

            return;
        }

        // Refresh thành công: lấy Result Set mới từ Session.
        const refreshed = this.session.getResultSet(index);

        if (!refreshed) {
            await this.webview.postResultSetCommitted(index);

            postWebviewToast(
                this.panel,
                'info',
                'Dữ liệu đã được lưu nhưng không tìm thấy Result Set mới.'
            );

            return;
        }

        const accepted = await this.webview.postResultSetRefreshed(
            index,
            {
                index: refreshed.index,
                name: refreshed.name,
                columns: refreshed.columns,
                rows: refreshed.rows,
                rowCount: refreshed.rowCount,
                sourceTable: refreshed.sourceTable,
                primaryKeys: refreshed.primaryKeys,
                schema: refreshed.schema,
                canEdit: refreshed.canEdit,
                readOnlyReason: refreshed.readOnlyReason
            }
        );

        if (!accepted) {
            await this.webview.postResultSetCommitted(index);

            postWebviewToast(
                this.panel,
                'info',
                'Dữ liệu đã được lưu nhưng Webview không nhận được kết quả Refresh.'
            );

            return;
        }

        postWebviewToast(
            this.panel,
            'success',
            `Đã lưu ${refreshed.name}: Thêm ${summary.inserted}, Sửa ${summary.updated}, Xóa ${summary.deleted} dòng.`
        );
    }
}
