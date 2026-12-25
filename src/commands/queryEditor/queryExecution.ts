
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

export class QueryExecution {
    constructor(
        private readonly config: NamedSqlConfig,
        private readonly session: QueryEditorSession
    ) {}

    async execute(
        queryText: string,
        page = 1
    ): Promise<QueryExecutionResult | null> {
        const generation = this.session.beginExecution(page);

        try {
            const queryResult =
                await executeCustomSqlWithResultSets(
                    this.config,
                    queryText,
                    page
                );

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

            return {
                queryResult,
                resultSets,
                generation
            };

        } catch (error) {
            if (!this.session.isCurrent(generation)) {
                return null;
            }

            this.session.clearIfCurrent(generation);
            throw error;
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
