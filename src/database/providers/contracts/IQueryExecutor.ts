import type { DatabaseBatchResult, DatabaseQueryParameter, DatabaseQueryResult } from './providerTypes';

export interface IQueryExecutor {
    execute(query: string, parameters?: DatabaseQueryParameter[]): Promise<DatabaseQueryResult>;
    executeWithResultSets(
        query: string,
        parameters?: DatabaseQueryParameter[]
    ): Promise<DatabaseBatchResult>;
}