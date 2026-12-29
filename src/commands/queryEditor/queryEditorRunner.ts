
import * as vscode from 'vscode';

import type {
    PaginatedQueryResult
} from '../../sqlService';

import {
    extractSingleTableName,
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
import type { NamedSqlConfig } from '../../sqlService';
import { invalidateTableCache } from '../../database/queryCache';
import type {
    DisplayLabelDocument,
    ObjectDisplayLabel
} from '../../database/displayLabels';
import { hydrateVirtualJoins } from '../../database/virtualJoins';

export interface QueryEditorRunnerOptions {
    panel: vscode.WebviewPanel;
    session: QueryEditorSession;
    execution: QueryExecution;
    view: QueryEditorView;
    config: NamedSqlConfig;
    displayLabels: DisplayLabelDocument;
}

export class QueryEditorRunner {
    private readonly panel: vscode.WebviewPanel;
    private readonly session: QueryEditorSession;
    private readonly execution: QueryExecution;
    private readonly view: QueryEditorView;
    private readonly config: NamedSqlConfig;
    private readonly displayLabels: DisplayLabelDocument;

    constructor(options: QueryEditorRunnerOptions) {
        this.panel = options.panel;
        this.session = options.session;
        this.execution = options.execution;
        this.view = options.view;
        this.config = options.config;
        this.displayLabels = options.displayLabels;
    }

    async run(
        queryText: string,
        page: number = 1,
        noCache: boolean = false
    ): Promise<boolean> {
        /*
         * execute() gọi beginExecution() đồng bộ trước await.
         * Generation này dùng để nhận diện lỗi thuộc truy vấn nào.
         */
        const expectedGeneration =
            this.execution.getGeneration() + 1;
        const previousSession = this.session.getState();

        try {
            if (noCache) {
                const tableName = extractSingleTableName(queryText);
                if (tableName) {
                    invalidateTableCache(this.config, tableName);
                }
            }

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

            if (resultSets.length === 0) {
                if (previousSession.currentResultSets.length > 0) {
                    this.session.completeExecution(
                        outcome.generation,
                        previousSession.lastExecutedQuery || '',
                        previousSession.currentResultSets,
                        previousSession.lastExecutedPage
                    );
                }

                const affected = queryResult.rowsAffected.reduce(
                    (sum, value) => sum + value,
                    0
                );
                postWebviewToast(
                    this.panel,
                    'success',
                    `Thực thi thành công (${affected} dòng bị ảnh hưởng). Grid giữ nguyên; hãy chạy lại SELECT để tải dữ liệu mới.`
                );
                return true;
            }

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
            const hydratedObjects: ObjectDisplayLabel[] = [];

            for (const result of resultSets) {
                if (!result.sourceTable) {
                    continue;
                }

                const hydrated = await hydrateVirtualJoins(
                    this.config,
                    this.displayLabels,
                    result.sourceTable,
                    result.rows
                );
                hydratedObjects.push(...hydrated.objects);
            }

            const hydratedLabels: DisplayLabelDocument = {
                version: 1,
                activeDatabase: this.config.database,
                objects: hydratedObjects.length > 0
                    ? hydratedObjects
                    : this.displayLabels.objects
            };

            this.view.render({
                titleSuffix,
                resultRows: firstResult?.rows || [],
                queryText,
                detectedTable: detectedTable || 'dbo.TenBang',
                detectedPks,
                detectedSchemas,
                pagination,
                resultSets,
                displayLabels: hydratedLabels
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
