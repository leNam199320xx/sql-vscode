
import type {
    NamedSqlConfig,
    PaginatedQueryResult
} from '../types';

import { getOrCreatePool } from '../connectionPool';

import {
    normalizeQuery,
    getRecordsetColumns
} from './queryHelpers';

/**
 * Thực thi Custom SQL với cơ chế phân trang.
 *
 * - SELECT không có TOP/OFFSET: tự động phân trang.
 * - SELECT có TOP/OFFSET: thực thi trực tiếp.
 * - INSERT/UPDATE/DELETE: thực thi trực tiếp.
 * - Không thay đổi cơ chế cache của Data Grid.
 */
export async function executeCustomSql(
    cfg: NamedSqlConfig,
    rawQuery: string,
    page: number = 1,
    pageSize: number = 100
): Promise<PaginatedQueryResult> {
    const pool = await getOrCreatePool(cfg);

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

        const countRes = await pool.request().query(countSql);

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

        const dataRes = await pool.request().query(pagedSql);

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
    const result = await pool.request().query(cleanedQuery);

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
