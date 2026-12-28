
import type {
    NamedSqlConfig,
    QueryResultSet
} from '../../sqlService';

import {
    executeCustomSqlWithResultSets
} from '../../sqlService';

import {
    enrichResultSets
} from './resultSetMetadata';

import {
    QueryEditorSession
} from './queryEditorSession';

import {
    addQueryHistory
} from '../../database/queryHistory';

type ExecuteResult = ReturnType<
    typeof executeCustomSqlWithResultSets
> extends Promise<infer T>
    ? T
    : never;

export interface QueryExecutionResult {
    queryResult: ExecuteResult;
    resultSets: QueryResultSet[];
    generation: number;
}

export const QUERY_CANCELLED_MESSAGE = 'Đã hủy truy vấn.';

export class QueryExecution {
    private activeRequest: { cancel(): void } | undefined;
    private cancelRequested = false;

    constructor(
        private readonly config: NamedSqlConfig,
        private readonly session: QueryEditorSession
    ) {}

    /**
     * Hủy request SQL đang chạy. Trả về false nếu không có gì để hủy.
     */
    cancel(): boolean {
        if (!this.activeRequest) {
            return false;
        }

        this.cancelRequested = true;
        this.activeRequest.cancel();
        return true;
    }

    async execute(
        queryText: string,
        page = 1
    ): Promise<QueryExecutionResult | null> {
        const generation = this.session.beginExecution(page);
        this.cancelRequested = false;

        try {
            const queryResult =
                await executeCustomSqlWithResultSets(
                    this.config,
                    queryText,
                    page,
                    100,
                    {
                        onRequest: request => {
                            this.activeRequest = request;
                        }
                    }
                );

            this.activeRequest = undefined;

            if (!this.session.isCurrent(generation)) {
                return null;
            }

            const rawResultSets = Array.isArray(queryResult.resultSets)
                ? queryResult.resultSets
                : [];

            const resultSets = await enrichResultSets(
                this.config,
                queryText,
                rawResultSets
            );

            if (!this.session.isCurrent(generation)) {
                return null;
            }

            const accepted = this.session.completeExecution(
                generation,
                queryText,
                resultSets,
                page
            );

            if (!accepted) {
                return null;
            }

            void addQueryHistory({
                sql: queryText,
                connection: this.config.name || this.config.server,
                database: this.config.database,
                timestamp: Date.now(),
                status: 'success',
                rowCount: resultSets.reduce((total, item) => total + item.rowCount, 0)
            });

            return {
                queryResult,
                resultSets,
                generation
            };

        } catch (error) {
            this.activeRequest = undefined;

            if (!this.session.isCurrent(generation)) {
                return null;
            }

            this.session.clearIfCurrent(generation);

            const errorText = error instanceof Error ? error.message : String(error);
            const cancelled = this.cancelRequested;

            void addQueryHistory({
                sql: queryText,
                connection: this.config.name || this.config.server,
                database: this.config.database,
                timestamp: Date.now(),
                status: cancelled ? 'cancelled' : 'error',
                error: cancelled ? undefined : errorText
            });

            if (cancelled) {
                throw new Error(QUERY_CANCELLED_MESSAGE);
            }

            throw error;
        } finally {
            this.activeRequest = undefined;
        }
    }

    isCurrent(generation: number): boolean {
        return this.session.isCurrent(generation);
    }

    getGeneration(): number {
        return this.session.getGeneration();
    }

    getLastExecutedQuery(): string | undefined {
        return this.session.getLastExecutedQuery();
    }

    getResultSets(): QueryResultSet[] {
        return this.session.getResultSets();
    }

    getResultSet(index: number): QueryResultSet | undefined {
        return this.session.getResultSet(index);
    }

    getLastExecutedPage(): number {
        return this.session.getLastExecutedPage();
    }

    getSessionState() {
        return this.session.getState();
    }
}
