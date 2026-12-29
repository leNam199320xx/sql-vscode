import * as sql from 'mssql';
import type * as vscode from 'vscode';

import type { NamedSqlConfig } from './types';
import { isNonMssqlProvider, resolveProviderType } from './providerAdapters';

/**
 * Connection Pool registry.
 *
 * Mỗi database connection có một Pool riêng (dành cho MSSQL legacy).
 * Các provider khác (sqlite, mysql, postgres) được quản lý trong providerService.
 */
const connectionPools = new Map<string, sql.ConnectionPool>();

let secretStorage: vscode.SecretStorage | undefined;

/**
 * Gắn SecretStorage của VS Code để lưu mật khẩu ngoài settings.
 */
export function initSecretStorage(secrets: vscode.SecretStorage): void {
    secretStorage = secrets;
}

/**
 * Tạo khóa định danh kết nối.
 *
 * Hỗ trợ cả provider legacy (mssql) và provider mới (sqlite, mysql, postgres).
 */
export function getConnectionKey(
    cfg: NamedSqlConfig
): string {
    const provider = resolveProviderType(cfg);

    if (provider === 'sqlite') {
        return `sqlite::${cfg.database ?? ''}::`;
    }

    if (provider === 'mysql' || provider === 'postgres') {
        return `${provider}:${cfg.server ?? 'localhost'}:${cfg.port ?? 0}:${cfg.database ?? ''}:${cfg.user ?? ''}`;
    }

    return `${cfg.server}:${cfg.port || 1433}:${cfg.database}:${cfg.user}`;
}

function passwordSecretKey(cfg: NamedSqlConfig): string {
    return `sql-table-reader.password:${getConnectionKey(cfg)}`;
}

/**
 * Lưu mật khẩu của một kết nối vào SecretStorage.
 */
export async function storePassword(
    cfg: NamedSqlConfig,
    password: string
): Promise<void> {
    if (!secretStorage) {
        throw new Error('SecretStorage chưa được khởi tạo.');
    }
    await secretStorage.store(passwordSecretKey(cfg), password);
}

/**
 * Lấy mật khẩu: ưu tiên giá trị trong settings (tương thích cũ),
 * sau đó đến SecretStorage.
 */
async function resolvePassword(cfg: NamedSqlConfig): Promise<string | undefined> {
    if (cfg.password) {
        return cfg.password;
    }
    return secretStorage?.get(passwordSecretKey(cfg));
}

export async function withDatabase(
    cfg: NamedSqlConfig,
    database: string
): Promise<NamedSqlConfig> {
    return {
        ...cfg,
        database,
        password: await resolvePassword(cfg)
    };
}

/**
 * Lấy trạng thái kết nối hiện tại.
 *
 * Đối với provider non-MSSQL, kiểm tra thông qua providerService.
 */
export function isPoolConnected(
    cfg: NamedSqlConfig
): boolean {
    if (isNonMssqlProvider(cfg)) {
        const { providerIsPoolConnected } = require('./providerService.js');
        return providerIsPoolConnected(cfg);
    }

    return connectionPools.get(getConnectionKey(cfg))?.connected === true;
}

/**
 * Lấy Pool đang hoạt động hoặc tạo kết nối mới.
 *
 * Đối với provider non-MSSQL, delegate đến providerService để tạo provider instance.
 */
export async function getOrCreatePool(
    cfg: NamedSqlConfig
): Promise<sql.ConnectionPool> {
    if (isNonMssqlProvider(cfg)) {
        const { providerConnect } = await import('./providerService.js');
        await providerConnect(cfg);
        throw new Error(
            'Provider non-MSSQL không trả về sql.ConnectionPool. Dùng providerService để thao tác.'
        );
    }

    const key = getConnectionKey(cfg);
    const existingPool = connectionPools.get(key);

    if (existingPool && existingPool.connected) {
        return existingPool;
    }

    const { name, ...sqlConfig } = cfg;
    sqlConfig.password = await resolvePassword(cfg);

    const newPool = new sql.ConnectionPool(sqlConfig);

    await newPool.connect();

    connectionPools.set(key, newPool);

    return newPool;
}

/**
 * Đóng một Connection Pool cụ thể.
 *
 * Đối với provider non-MSSQL, delegate đến providerService.
 */
export async function closePool(cfg: NamedSqlConfig): Promise<void> {
    if (isNonMssqlProvider(cfg)) {
        const { providerDisconnect } = await import('./providerService.js');
        await providerDisconnect(cfg);
        return;
    }

    const key = getConnectionKey(cfg);
    const pool = connectionPools.get(key);

    if (!pool) {
        return;
    }

    connectionPools.delete(key);

    try {
        await pool.close();
    } catch {
        connectionPools.delete(key);
    }
}

/**
 * Đóng tất cả Connection Pool và provider connections.
 */
export async function closeAllPools(): Promise<void> {
    for (const pool of connectionPools.values()) {
        await pool.close();
    }

    connectionPools.clear();

    const { providerCloseAllPools } = await import('./providerService.js');
    await providerCloseAllPools();
}
