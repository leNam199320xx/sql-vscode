
import type { NamedSqlConfig } from './types';
import { getConnectionKey } from './connectionPool';

export interface CacheEntry<T = any> {
    data: T;
    timestamp: number;
}

const queryCache = new Map<string, CacheEntry>();

const CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Tạo cache key cho một bảng.
 */
export function getTableCacheKey(
    cfg: NamedSqlConfig,
    tableName: string
): string {
    return `${getConnectionKey(cfg)}::${tableName.toLowerCase()}`;
}

/**
 * Lấy dữ liệu từ cache nếu còn hiệu lực.
 */
export function getCachedTableData<T = any[]>(
    cfg: NamedSqlConfig,
    tableName: string,
    now: number = Date.now()
): CacheEntry<T> | undefined {
    const cacheKey = getTableCacheKey(cfg, tableName);
    const cached = queryCache.get(cacheKey);

    if (!cached) {
        return undefined;
    }

    if (now - cached.timestamp >= CACHE_TTL_MS) {
        queryCache.delete(cacheKey);
        return undefined;
    }

    return cached as CacheEntry<T>;
}

/**
 * Lưu dữ liệu vào cache.
 */
export function setCachedTableData<T = any[]>(
    cfg: NamedSqlConfig,
    tableName: string,
    data: T,
    timestamp: number = Date.now()
): void {
    const cacheKey = getTableCacheKey(cfg, tableName);

    queryCache.set(cacheKey, {
        data,
        timestamp
    });
}

/**
 * Xóa cache của một bảng.
 */
export function invalidateTableCache(
    cfg: NamedSqlConfig,
    tableName: string
): void {
    queryCache.delete(
        getTableCacheKey(cfg, tableName)
    );
}

/**
 * Xóa toàn bộ query cache.
 */
export function clearQueryCache(): void {
    queryCache.clear();
}

/**
 * Kiểm tra số lượng cache entry.
 */
export function getQueryCacheSize(): number {
    return queryCache.size;
}

/**
 * Xóa các cache đã hết hạn.
 */
export function pruneExpiredCache(
    now: number = Date.now()
): number {
    let removed = 0;

    for (const [key, entry] of queryCache.entries()) {
        if (now - entry.timestamp >= CACHE_TTL_MS) {
            queryCache.delete(key);
            removed++;
        }
    }

    return removed;
}
