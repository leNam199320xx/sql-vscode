
import type {
    NamedSqlConfig,
    QueryResultSet,
    MultiResultQueryResult
} from '../types';

import { getOrCreatePool } from '../connectionPool';
import { splitSqlStatements } from '../resultSetSource';

import {
    normalizeQuery,
    getRecordsetColumns,
    shouldAutoPaginate,
    splitGoBatches,
    QueryControl
} from './queryHelpers';

import { executeCustomSql } from './queryExecution';
import { recordSqlExecution } from '../../sqlMonitor/sqlExecutionMonitor';

/**
 * Tạo Result Set mặc định Read-only.
 */
const createResultSet = (
    recordset: any,
    index: number
): QueryResultSet => {
    const rows = Array.isArray(recordset)
        ? recordset
        : [];

    const columns = getRecordsetColumns(recordset);

    return {
        index,
        name: `Result ${index + 1}`,
        columns,
        rows,
        rowCount: rows.length,

        sourceTable: undefined,
        primaryKeys: [],
        schema: [],

        canEdit: false,
        readOnlyReason: 'Chưa xác định metadata bảng nguồn.'
    };
};

/**
 * Thực thi một batch (không chứa dòng GO) và trả về Result Sets.
 */
async function executeBatchWithResultSets(
    cfg: NamedSqlConfig,
    batchSql: string,
    page: number,
    pageSize: number,
    control?: QueryControl
): Promise<MultiResultQueryResult> {

    // 1. Tách SQL trước khi chuẩn hóa.
    // Giữ nguyên xuống dòng để nhận diện nhiều câu SELECT.
    const rawStatements = splitSqlStatements(batchSql);

    const statements = rawStatements
        .map(statement => normalizeQuery(statement))
        .filter(statement => statement.length > 0);

    if (statements.length === 0) {
        throw new Error('Không tìm thấy câu lệnh SQL hợp lệ.');
    }

    // 2. Chuẩn hóa batch cho SQL Server.
    const executionQuery = statements.join(';\n');

    // 3. CASE 1: Một SELECT thông thường
    // Giữ nguyên cơ chế phân trang hiện tại.
    if (
        statements.length === 1 &&
        shouldAutoPaginate(statements[0])
    ) {
        const result = await executeCustomSql(
            cfg,
            statements[0],
            page,
            pageSize,
            control
        );

        const resultSet: QueryResultSet = {
            index: 0,
            name: 'Result 1',

            columns: result.columns || (
                result.rows.length > 0
                    ? Object.keys(result.rows[0])
                    : []
            ),

            rows: result.rows,
            rowCount: result.rows.length,

            sourceTable: undefined,
            primaryKeys: [],
            schema: [],

            canEdit: false,
            readOnlyReason: 'Chưa xác định metadata bảng nguồn.'
        };

        return {
            resultSets: [resultSet],
            resultSetCount: 1,
            isMultiResult: false,

            rowsAffected: result.rowsAffected > 0
                ? [result.rowsAffected]
                : [],

            isPaginated: result.isPaginated,
            page: result.page,
            pageSize: result.pageSize,
            totalRows: result.totalRows
        };
    }

    // 4. CASE 2: TOP, OFFSET hoặc nhiều câu SQL
    const pool = await getOrCreatePool(cfg);
    const request = pool.request();

    control?.onRequest?.(request);

    request.multiple = true;

    const result = await request.query(executionQuery);

    // 5. Lấy tất cả Result Sets
    const recordsets = Array.isArray(result.recordsets)
        ? result.recordsets
        : (
            result.recordset
                ? [result.recordset]
                : []
        );

    const resultSets: QueryResultSet[] = recordsets.map(
        (recordset: any, index: number) =>
            createResultSet(recordset, index)
    );

    // 6. Tổng hợp số dòng ảnh hưởng
    const rowsAffected = Array.isArray(result.rowsAffected)
        ? result.rowsAffected
        : [];

    const totalRows = resultSets.reduce(
        (total, item) => total + item.rowCount,
        0
    );

    return {
        resultSets,
        resultSetCount: resultSets.length,
        isMultiResult: resultSets.length > 1,
        rowsAffected,
        isPaginated: false,
        page: 1,
        pageSize: 0,
        totalRows
    };
}

/**
 * Thực thi Custom SQL và trả về nhiều Result Sets.
 *
 * Quy tắc:
 *
 * 1. SQL có dòng GO:
 *    Chạy từng batch theo thứ tự, gộp Result Sets của tất cả batch.
 *
 * 2. Một SELECT thông thường:
 *    Giữ nguyên cơ chế phân trang hiện tại.
 *
 * 3. SELECT có TOP/OFFSET:
 *    Thực thi trực tiếp và trả về một Result Set.
 *
 * 4. Nhiều câu SQL:
 *    Sử dụng request.multiple để nhận toàn bộ Result Sets.
 *
 * 5. Không có Result Set:
 *    Trả về mảng rỗng và giữ rowsAffected.
 *
 * API cũ executeCustomSql() vẫn được giữ nguyên.
 */
async function executeCustomSqlWithResultSetsInternal(
    cfg: NamedSqlConfig,
    rawQuery: string,
    page: number = 1,
    pageSize: number = 100,
    control?: QueryControl
): Promise<MultiResultQueryResult> {

    // 1. Validate đầu vào
    if (!rawQuery || !rawQuery.trim()) {
        throw new Error('Câu SQL không được để trống.');
    }

    const batches = splitGoBatches(rawQuery);

    if (batches.length === 0) {
        throw new Error('Không tìm thấy câu lệnh SQL hợp lệ.');
    }

    // 2. Một batch, chạy một lần: giữ nguyên đường xử lý cũ.
    if (batches.length === 1 && batches[0].repeat === 1) {
        return executeBatchWithResultSets(
            cfg,
            batches[0].sql,
            page,
            pageSize,
            control
        );
    }

    // 3. Nhiều batch hoặc GO n: chạy tuần tự và gộp Result Sets.
    const resultSets: QueryResultSet[] = [];
    const rowsAffected: number[] = [];

    for (const batch of batches) {
        for (let run = 0; run < batch.repeat; run++) {
            const batchResult = await executeBatchWithResultSets(
                cfg,
                batch.sql,
                1,
                pageSize,
                control
            );

            for (const resultSet of batchResult.resultSets) {
                resultSets.push({
                    ...resultSet,
                    index: resultSets.length,
                    name: `Result ${resultSets.length + 1}`
                });
            }

            rowsAffected.push(...batchResult.rowsAffected);
        }
    }

    const totalRows = resultSets.reduce(
        (total, item) => total + item.rowCount,
        0
    );

    return {
        resultSets,
        resultSetCount: resultSets.length,
        isMultiResult: resultSets.length > 1,
        rowsAffected,
        isPaginated: false,
        page: 1,
        pageSize: 0,
        totalRows
    };
}


export async function executeCustomSqlWithResultSets(
    cfg: NamedSqlConfig,
    rawQuery: string,
    page: number = 1,
    pageSize: number = 100,
    control?: QueryControl
): Promise<MultiResultQueryResult> {
    const startedAt = Date.now();
    try {
        const result = await executeCustomSqlWithResultSetsInternal(cfg, rawQuery, page, pageSize, control);
        recordSqlExecution({
            connection: String(cfg.name || cfg.server || 'Database'),
            database: String(cfg.database || ''),
            provider: String(cfg.provider || 'mssql'),
            source: 'Query Editor (multi-result)',
            sql: rawQuery,
            durationMs: Date.now() - startedAt,
            status: 'success',
            rowsAffected: result.rowsAffected.reduce((sum, value) => sum + value, 0)
        });
        return result;
    } catch (error) {
        recordSqlExecution({
            connection: String(cfg.name || cfg.server || 'Database'),
            database: String(cfg.database || ''),
            provider: String(cfg.provider || 'mssql'),
            source: 'Query Editor (multi-result)',
            sql: rawQuery,
            durationMs: Date.now() - startedAt,
            status: 'error',
            error: error instanceof Error ? error.message : String(error)
        });
        throw error;
    }
}
