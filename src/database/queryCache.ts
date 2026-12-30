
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
function normalizeTableCacheName(tableName: string): string {
    const input = tableName?.trim();

    if (!input) {
        throw new Error('Tên bảng không được để trống.');
    }

    const parts: string[] = [];
    let current = '';
    let quote: '[' | '"' | '`' | null = null;

    for (let i = 0; i < input.length; i++) {
        const char = input[i];

        if (quote !== null) {
            const closing = quote === '[' ? ']' : quote;

            if (char === closing) {
                if (input[i + 1] === closing) {
                    current += closing;
                    i++;
                } else {
                    quote = null;
                }
            } else {
                current += char;
            }

            continue;
        }

        if (
            current.trim().length === 0 &&
            (char === '[' || char === '"' || char === '`')
        ) {
            quote = char as '[' | '"' | '`';
            continue;
        }

        if (char === '.') {
            const part = current.trim();

            if (!part) {
                throw new Error('Tên bảng không hợp lệ.');
            }

            parts.push(part);
            current = '';
            continue;
        }

        if (char === ']' || char === '"' || char === '`') {
            throw new Error('Tên bảng có dấu quote không hợp lệ.');
        }

        current += char;
    }

    if (quote !== null) {
        throw new Error('Tên bảng chưa đóng dấu quote.');
    }

    const lastPart = current.trim();

    if (!lastPart || parts.length >= 3) {
        throw new Error('Tên bảng không hợp lệ.');
    }

    parts.push(lastPart);

    return parts.map(part => part.toLowerCase()).join('.');
}

/**
 * Tạo cache key theo tên object đã chuẩn hóa.
 * Ví dụ dbo.Users và [dbo].[Users] dùng chung cache key.
 */
export function getTableCacheKey(
    cfg: NamedSqlConfig,
    tableName: string
): string {
    return `${getConnectionKey(cfg)}::${normalizeTableCacheName(tableName)}`;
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
