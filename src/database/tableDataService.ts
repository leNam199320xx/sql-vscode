
import type { NamedSqlConfig } from './types';

import {
    getOrCreatePool
} from './connectionPool';

import {
    getCachedTableData,
    setCachedTableData
} from './queryCache';
import { quoteTableName } from './sqlIdentifiers';

/**
 * Đọc dữ liệu của một Table có hỗ trợ Cache.
 *
 * - Mặc định lấy dữ liệu từ Cache nếu còn hiệu lực.
 * - bypassCache = true để truy vấn SQL Server trực tiếp.
 * - Giữ nguyên giới hạn TOP 200 của Data Grid hiện tại.
 */
export async function fetchTableData(
    cfg: NamedSqlConfig,
    tableName: string,
    bypassCache = false,
    filter?: { column: string; value: unknown }
): Promise<{
    rows: any[];
    fromCache: boolean;
    timestamp: number;
}> {
    const now = Date.now();

    // 1. Kiểm tra Cache.
    if (!bypassCache && !filter) {
        const cached = getCachedTableData<any[]>(
            cfg,
            tableName,
            now
        );

        if (cached) {
            return {
                rows: cached.data,
                fromCache: true,
                timestamp: cached.timestamp
            };
        }
    }

    // 2. Lấy kết nối.
    const pool = await getOrCreatePool(cfg);

    // 3. Chuẩn hóa tên bảng.
    const safeTableName = quoteTableName(tableName);
    const whereClause = filter
        ? ` WHERE ${quoteIdentifier(filter.column)} = @filterValue`
        : '';
    const request = pool.request();
    if (filter) {
        request.input('filterValue', filter.value);
    }

    // 4. Truy vấn dữ liệu.
    const result = await request.query(
        `SELECT TOP 200 * FROM ${safeTableName}${whereClause}`
    );

    const rows = result.recordset || [];

    // 5. Cập nhật Cache.
    if (!filter) {
        setCachedTableData(
            cfg,
            tableName,
            rows,
            now
        );
    }

    return {
        rows,
        fromCache: false,
        timestamp: now
    };
}

function quoteIdentifier(identifier: string): string {
    return `[${identifier.trim().replace(/[\[\]]/g, '')}]`;
}
