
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
    shouldAutoPaginate
} from './queryHelpers';

import { executeCustomSql } from './queryExecution';

/**
 * Thực thi Custom SQL và trả về nhiều Result Sets.
 *
 * Quy tắc:
 *
 * 1. Một SELECT thông thường:
 *    Giữ nguyên cơ chế phân trang hiện tại.
 *
 * 2. SELECT có TOP/OFFSET:
 *    Thực thi trực tiếp và trả về một Result Set.
 *
 * 3. Nhiều câu SQL:
 *    Sử dụng request.multiple để nhận toàn bộ Result Sets.
 *
 * 4. Không có Result Set:
 *    Trả về mảng rỗng và giữ rowsAffected.
 *
 * API cũ executeCustomSql() vẫn được giữ nguyên.
 */
export async function executeCustomSqlWithResultSets(
    cfg: NamedSqlConfig,
    rawQuery: string,
    page: number = 1,
    pageSize: number = 100
): Promise<MultiResultQueryResult> {

    // 1. Validate đầu vào
    if (!rawQuery || !rawQuery.trim()) {
        throw new Error('Câu SQL không được để trống.');
    }

    // 2. Tách SQL trước khi chuẩn hóa.
    // Giữ nguyên xuống dòng để nhận diện nhiều câu SELECT.
    const rawStatements = splitSqlStatements(rawQuery);

    const statements = rawStatements
        .map(statement => normalizeQuery(statement))
        .filter(statement => statement.length > 0);

    if (statements.length === 0) {
        throw new Error('Không tìm thấy câu lệnh SQL hợp lệ.');
    }

    // 3. Chuẩn hóa batch cho SQL Server.
    const executionQuery = statements.join(';\n');

    // 4. Tạo Result Set mặc định Read-only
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

    // 5. CASE 1: Một SELECT thông thường
    // Giữ nguyên cơ chế phân trang hiện tại.
    if (
        statements.length === 1 &&
        shouldAutoPaginate(statements[0])
    ) {
        const result = await executeCustomSql(
            cfg,
            statements[0],
            page,
            pageSize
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

    // 6. CASE 2: TOP, OFFSET hoặc nhiều câu SQL
    const pool = await getOrCreatePool(cfg);
    const request = pool.request();

    request.multiple = true;

    const result = await request.query(executionQuery);

    // 7. Lấy tất cả Result Sets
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

    // 8. Tổng hợp số dòng ảnh hưởng
    const rowsAffected = Array.isArray(result.rowsAffected)
        ? result.rowsAffected
        : [];

    const totalRows = resultSets.reduce(
        (total, item) => total + item.rowCount,
        0
    );

    // 9. Trả kết quả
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
