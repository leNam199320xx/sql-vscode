import type {
    DatabaseBatchResult,
    DatabaseQueryParameter,
    DatabaseQueryResultSet
} from '../providers/contracts/providerTypes';
import type { NamedSqlConfig } from '../types';

import { getOrCreatePool } from '../connectionPool';

import { getRecordsetColumns } from './queryHelpers';

async function executeWithParameters(
    cfg: NamedSqlConfig,
    query: string,
    parameters: DatabaseQueryParameter[]
): Promise<DatabaseBatchResult> {
    const pool = await getOrCreatePool(cfg);
    const request = pool.request();

    for (const parameter of parameters) {
        request.input(parameter.name, parameter.value);
    }

    request.multiple = true;

    const result = await request.query(query);
    const recordsets: unknown[] = Array.isArray(result.recordsets)
        ? result.recordsets
        : result.recordset
            ? [result.recordset]
            : [];

    const resultSets: DatabaseQueryResultSet[] = recordsets.map(
        recordset => ({
            columns: getRecordsetColumns(recordset),
            rows: recordset as Record<string, unknown>[],
            rowsAffected: 0
        })
    );

    return {
        resultSets,
        rowsAffected: Array.isArray(result.rowsAffected)
            ? result.rowsAffected
            : [],
        isMultiResult: resultSets.length > 1
    };
}

export async function executeDirectWithResultSets(
    cfg: NamedSqlConfig,
    query: string
): Promise<DatabaseBatchResult> {
    return executeWithParameters(cfg, query, []);
}

export async function executeParameterizedWithResultSets(
    cfg: NamedSqlConfig,
    query: string,
    parameters: DatabaseQueryParameter[]
): Promise<DatabaseBatchResult> {
    return executeWithParameters(cfg, query, parameters);
}