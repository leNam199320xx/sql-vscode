
import * as vscode from 'vscode';

import type {
    PaginatedQueryResult
} from '../../sqlService';

import {
    postWebviewToast
} from '../gridHelpers';

import {
    QueryEditorSession
} from './queryEditorSession';

import {
    QueryExecution,
    QUERY_CANCELLED_MESSAGE
} from './queryExecution';

import {
    QueryEditorView
} from './queryEditorView';

export interface QueryEditorRunnerOptions {
    panel: vscode.WebviewPanel;
    session: QueryEditorSession;
    execution: QueryExecution;
    view: QueryEditorView;
}

export class QueryEditorRunner {
    private readonly panel: vscode.WebviewPanel;
    private readonly session: QueryEditorSession;
    private readonly execution: QueryExecution;
    private readonly view: QueryEditorView;

    constructor(options: QueryEditorRunnerOptions) {
        this.panel = options.panel;
        this.session = options.session;
        this.execution = options.execution;
        this.view = options.view;
    }

    async run(
        queryText: string,
        page: number = 1
    ): Promise<boolean> {
        /*
         * execute() gọi beginExecution() đồng bộ trước await.
         * Generation này dùng để nhận diện lỗi thuộc truy vấn nào.
         */
        const expectedGeneration =
            this.execution.getGeneration() + 1;

        try {
            const outcome = await this.execution.execute(
                queryText,
                page
            );

            // Truy vấn đã bị lần chạy mới thay thế.
            if (!outcome) {
                return false;
            }

            if (!this.execution.isCurrent(outcome.generation)) {
                return false;
            }

            const {
                queryResult,
                resultSets
            } = outcome;

            const isMultiResult = resultSets.length > 1;
            const firstResult = resultSets[0];

            const detectedTable =
                resultSets.length === 1
                    ? firstResult.sourceTable
                    : undefined;

            const detectedPks =
                resultSets.length === 1
                    ? firstResult.primaryKeys || []
                    : [];

            const detectedSchemas =
                resultSets.length === 1
                    ? firstResult.schema || []
                    : [];

            const pagination: PaginatedQueryResult | undefined =
                resultSets.length === 1
                    ? {
                        rows: firstResult.rows,
                        columns: firstResult.columns,
                        rowsAffected: firstResult.rowCount,
                        isPaginated: queryResult.isPaginated,
                        page: queryResult.page,
                        pageSize: queryResult.pageSize,
                        totalRows: queryResult.totalRows
                    }
                    : undefined;

            const titleSuffix = isMultiResult
                ? `${resultSets.length} Result Sets`
                : detectedTable
                    ? `Query: ${detectedTable}`
                    : 'Kết quả truy vấn';

            this.view.render({
                titleSuffix,
                resultRows: firstResult?.rows || [],
                queryText,
                detectedTable: detectedTable || 'dbo.TenBang',
                detectedPks,
                detectedSchemas,
                pagination,
                resultSets
            });

            let messageText: string;

            if (isMultiResult) {
                messageText =
                    `Truy vấn trả về ${resultSets.length} Result Sets.`;

            } else if (queryResult.isPaginated && firstResult) {
                messageText =
                    `Trang ${queryResult.page} (${firstResult.rowCount}/${queryResult.totalRows} dòng).`;

            } else if (firstResult) {
                messageText =
                    `Truy vấn trả về ${firstResult.rowCount} dòng.`;

            } else {
                const affected = queryResult.rowsAffected.reduce(
                    (sum, value) => sum + value,
                    0
                );

                messageText =
                    `Thực thi thành công (${affected} dòng bị ảnh hưởng).`;
            }

            postWebviewToast(
                this.panel,
                'success',
                messageText
            );

            return true;

        } catch (error: unknown) {
            // Không render lỗi thuộc truy vấn cũ.
            if (
                this.execution.getGeneration() !==
                expectedGeneration
            ) {
                return false;
            }

            const errorMessage = error instanceof Error
                ? error.message
                : String(error);

            if (errorMessage === QUERY_CANCELLED_MESSAGE) {
                postWebviewToast(this.panel, 'info', errorMessage);
                return false;
            }

            this.view.renderEmpty(queryText);

            postWebviewToast(
                this.panel,
                'error',
                `Lỗi SQL: ${errorMessage}`
            );

            return false;
        }
    }

    cancel(): boolean {
        return this.execution.cancel();
    }

    getGeneration(): number {
        return this.session.getGeneration();
    }
}
