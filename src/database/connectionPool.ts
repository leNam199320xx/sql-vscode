import * as sql from 'mssql';
import type * as vscode from 'vscode';

import type {
    NamedSqlConfig
} from './types';

/**
 * Connection Pool registry.
 *
 * Mỗi database connection có một Pool riêng.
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
 */
export function getConnectionKey(
    cfg: NamedSqlConfig
): string {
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
 */
export function isPoolConnected(
    cfg: NamedSqlConfig
): boolean {
    return connectionPools.get(getConnectionKey(cfg))?.connected === true;
}

/**
 * Lấy Pool đang hoạt động hoặc tạo kết nối mới.
 */
export async function getOrCreatePool(
    cfg: NamedSqlConfig
): Promise<sql.ConnectionPool> {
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
 * Đóng tất cả Connection Pool.
 */
export async function closeAllPools(): Promise<void> {
    for (const pool of connectionPools.values()) {
        await pool.close();
    }

    connectionPools.clear();
}
