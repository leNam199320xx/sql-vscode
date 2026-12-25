
import type {
    NamedSqlConfig,
    SqlStreamOptions,
    SqlStreamResult
} from '../types';

import { streamQueryRows } from './streamEngine';

import {
    quoteExportTableName,
    validateReadOnlySelectQuery
} from './exportValidation';

/**
 * Export toàn bộ dữ liệu của một bảng.
 *
 * Không dùng TOP 200.
 * Không sử dụng queryCache.
 */
export async function streamFullTableData(
    cfg: NamedSqlConfig,
    tableName: string,
    options: SqlStreamOptions
): Promise<SqlStreamResult> {
    const safeTableName = quoteExportTableName(tableName);

    const query = `SELECT * FROM ${safeTableName}`;

    return streamQueryRows(
        cfg,
        query,
        options
    );
}

/**
 * Export toàn bộ kết quả của một câu SELECT.
 *
 * Không dùng pagination của Data Grid.
 * Không hỗ trợ DML hoặc nhiều statement.
 */
export async function streamFullCustomQueryData(
    cfg: NamedSqlConfig,
    rawQuery: string,
    options: SqlStreamOptions
): Promise<SqlStreamResult> {
    const safeQuery = validateReadOnlySelectQuery(rawQuery);

    return streamQueryRows(
        cfg,
        safeQuery,
        options
    );
}
