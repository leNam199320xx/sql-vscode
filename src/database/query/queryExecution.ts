
import type * as sql from 'mssql';

import type {
    NamedSqlConfig,
    PaginatedQueryResult
} from '../types';

import { getOrCreatePool } from '../connectionPool';
import { recordSqlExecution } from '../../sqlMonitor/sqlExecutionMonitor';

import {
    normalizeQuery,
    getRecordsetColumns,
    splitGoBatches,
    QueryControl,
    SqlBatch
} from './queryHelpers';

/**
 * Tạo request và báo cho `control` biết để có thể hủy.
 */
function createRequest(
    pool: sql.ConnectionPool,
    control?: QueryControl
): sql.Request {
    const request = pool.request();
    control?.onRequest?.(request);
    return request;
}

/**
 * Chạy lần lượt các batch tách bởi GO. Kết quả là recordset của batch cuối
 * và tổng số dòng bị ảnh hưởng.
 */
async function executeGoBatches(
    pool: sql.ConnectionPool,
    batches: SqlBatch[],
    control?: QueryControl
): Promise<PaginatedQueryResult> {
    let lastRecordset: any[] = [];
    let rowsAffected = 0;

    for (const batch of batches) {
        const query = normalizeQuery(batch.sql);

        for (let run = 0; run < batch.repeat; run++) {
            const result = await createRequest(pool, control).query(query);

            const recordsets = Array.isArray(result.recordsets)
                ? result.recordsets
                : [];

            if (recordsets.length > 0) {
                lastRecordset = recordsets[recordsets.length - 1];
            }

            rowsAffected += Array.isArray(result.rowsAffected)
                ? result.rowsAffected.reduce((sum, value) => sum + value, 0)
                : 0;
        }
    }

    return {
        rows: lastRecordset,
        columns: getRecordsetColumns(lastRecordset),
        rowsAffected,
        isPaginated: false,
        page: 1,
        pageSize: lastRecordset.length,
        totalRows: lastRecordset.length
    };
}

/**
 * Thực thi Custom SQL với cơ chế phân trang.
 *
 * - SQL có dòng GO: chạy từng batch theo thứ tự.
 * - SELECT không có TOP/OFFSET: tự động phân trang.
 * - SELECT có TOP/OFFSET: thực thi trực tiếp.
 * - INSERT/UPDATE/DELETE: thực thi trực tiếp.
 * - Không thay đổi cơ chế cache của Data Grid.
 */
async function executeCustomSqlInternal(
    cfg: NamedSqlConfig,
    rawQuery: string,
    page: number = 1,
    pageSize: number = 100,
    control?: QueryControl
): Promise<PaginatedQueryResult> {
    const pool = await getOrCreatePool(cfg);

    const batches = splitGoBatches(rawQuery);

    if (batches.length === 0) {
        throw new Error('Câu SQL không được để trống.');
    }

    if (batches.length > 1 || batches[0].repeat > 1) {
        return executeGoBatches(pool, batches, control);
    }

    const cleanedQuery = normalizeQuery(rawQuery);

    if (!cleanedQuery) {
        throw new Error('Câu SQL không được để trống.');
    }

    // Loại bỏ comment để kiểm tra cấu trúc câu lệnh.
    const noCommentSql = cleanedQuery
        .replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/--[^\r\n]*/g, ' ')
        .trim();

    // Kiểm tra SELECT đơn không có TOP và OFFSET.
    const isSingleSelect =
        /^SELECT\b/i.test(noCommentSql) &&
        !noCommentSql.includes(';');

    const hasTopOrOffset =
        /\b(TOP|OFFSET)\b/i.test(noCommentSql);

    if (isSingleSelect && !hasTopOrOffset) {
        const safePage = Math.max(
            1,
            Math.floor(page)
        );

        const safePageSize = Math.max(
            1,
            Math.floor(pageSize)
        );

        const offset = (safePage - 1) * safePageSize;

        // Tách ORDER BY ở cấp ngoài cùng theo cơ chế hiện tại.
        let baseQuery = cleanedQuery;

        let orderByClause = 'ORDER BY (SELECT NULL)';

        const orderMatch = cleanedQuery.match(
            /\bORDER\s+BY\s+([^()]+)$/i
        );

        if (orderMatch) {
            orderByClause = orderMatch[0];

            baseQuery = cleanedQuery
                .slice(0, orderMatch.index)
                .trim();
        }

        // 1. Đếm tổng số dòng.
        const countSql = `
            SELECT COUNT(*) AS TotalCount
            FROM (${baseQuery}) AS _CountSub
        `;

        const countRes = await createRequest(pool, control).query(countSql);

        const totalRows: number =
            countRes.recordset[0]?.TotalCount || 0;

        // 2. Lấy dữ liệu của trang hiện tại.
        const pagedSql = `
            SELECT *
            FROM (${baseQuery}) AS _PagedSub
            ${orderByClause}
            OFFSET ${offset} ROWS
            FETCH NEXT ${safePageSize} ROWS ONLY
        `;

        const dataRes = await createRequest(pool, control).query(pagedSql);

        const rows = dataRes.recordset || [];

        return {
            rows,
            columns: getRecordsetColumns(dataRes.recordset),
            rowsAffected: rows.length,
            isPaginated: true,
            page: safePage,
            pageSize: safePageSize,
            totalRows
        };
    }

    // Trường hợp TOP, OFFSET hoặc các câu lệnh khác.
    const result = await createRequest(pool, control).query(cleanedQuery);

    const recordsets = Array.isArray(result.recordsets)
        ? result.recordsets
        : [];

    const lastRecordset = recordsets.length > 0
        ? recordsets[recordsets.length - 1]
        : (result.recordset || []);

    const rowsAffected = Array.isArray(result.rowsAffected)
        ? result.rowsAffected.reduce(
            (sum, value) => sum + value,
            0
        )
        : 0;

    return {
        rows: lastRecordset,
        columns: getRecordsetColumns(lastRecordset),
        rowsAffected,
        isPaginated: false,
        page: 1,
        pageSize: lastRecordset.length,
        totalRows: lastRecordset.length
    };
}


/** Ghi nhận toàn bộ lần chạy SQL từ Query Editor (bao gồm lỗi). */
export async function executeCustomSql(
    cfg: NamedSqlConfig,
    rawQuery: string,
    page: number = 1,
    pageSize: number = 100,
    control?: QueryControl
): Promise<PaginatedQueryResult> {
    const startedAt = Date.now();
    try {
        const result = await executeCustomSqlInternal(cfg, rawQuery, page, pageSize, control);
        recordSqlExecution({
            connection: String(cfg.name || cfg.server || 'Database'),
            database: String(cfg.database || ''),
            provider: String(cfg.provider || 'mssql'),
            source: 'Query Editor',
            sql: rawQuery,
            durationMs: Date.now() - startedAt,
            status: 'success',
            rowsAffected: result.rowsAffected
        });
        return result;
    } catch (error) {
        recordSqlExecution({
            connection: String(cfg.name || cfg.server || 'Database'),
            database: String(cfg.database || ''),
            provider: String(cfg.provider || 'mssql'),
            source: 'Query Editor',
            sql: rawQuery,
            durationMs: Date.now() - startedAt,
            status: 'error',
            error: error instanceof Error ? error.message : String(error)
        });
        throw error;
    }
}
