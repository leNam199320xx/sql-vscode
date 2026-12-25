
import type { NamedSqlConfig } from './types';

import {
    getOrCreatePool
} from './connectionPool';

import {
    getCachedTableData,
    setCachedTableData
} from './queryCache';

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
    bypassCache = false
): Promise<{
    rows: any[];
    fromCache: boolean;
    timestamp: number;
}> {
    const now = Date.now();

    // 1. Kiểm tra Cache.
    if (!bypassCache) {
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
    const safeTableName = tableName
        .split('.')
        .map(part => `[${part.replace(/[\[\]]/g, '')}]`)
        .join('.');

    // 4. Truy vấn dữ liệu.
    const result = await pool.request().query(
        `SELECT TOP 200 * FROM ${safeTableName}`
    );

    const rows = result.recordset || [];

    // 5. Cập nhật Cache.
    setCachedTableData(
        cfg,
        tableName,
        rows,
        now
    );

    return {
        rows,
        fromCache: false,
        timestamp: now
    };
}
