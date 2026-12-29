import type {
    DatabaseConnectionConfig,
    DatabaseProviderType,
    LegacySqlServerConnectionConfig,
    MsSqlConnectionConfig,
    MySqlConnectionConfig,
    PostgresConnectionConfig,
    SQLiteConnectionConfig
} from './providers/contracts/providerTypes';
import type { NamedSqlConfig } from './types';

/**
 * Xác định loại provider từ config.
 * Nếu không có trường provider, mặc định là 'mssql' để tương thích ngược.
 */
export function resolveProviderType(
    cfg: NamedSqlConfig
): DatabaseProviderType {
    return (cfg.provider ?? 'mssql') as DatabaseProviderType;
}

/**
 * Chuyển đổi NamedSqlConfig (định dạng cũ, tối ưu cho SQL Server)
 * sang DatabaseConnectionConfig phù hợp với từng provider.
 */
export function toProviderConfig(
    cfg: NamedSqlConfig
): DatabaseConnectionConfig {
    const provider = resolveProviderType(cfg);

    const baseConnectTimeout = cfg.connectionTimeout ?? 10000;
    const baseRequestTimeout = cfg.requestTimeout ?? 30000;
    const mssqlOptions = cfg.options as
        | {
              encrypt?: boolean;
              trustServerCertificate?: boolean;
              enableArithAbort?: boolean;
              [key: string]: unknown;
          }
        | undefined;

    switch (provider) {
        case 'mssql': {
            const mssqlCfg: MsSqlConnectionConfig = {
                provider: 'mssql',
                name: cfg.name,
                server: cfg.server ?? 'localhost',
                port: cfg.port ?? 1433,
                database: cfg.database ?? '',
                user: cfg.user ?? '',
                password: cfg.password,
                connectTimeout: baseConnectTimeout,
                requestTimeout: baseRequestTimeout,
                options: {
                    encrypt: mssqlOptions?.encrypt ?? false,
                    trustServerCertificate:
                        mssqlOptions?.trustServerCertificate ?? true,
                    enableArithAbort: mssqlOptions?.enableArithAbort ?? true,
                    ...mssqlOptions
                }
            };
            return mssqlCfg;
        }

        case 'sqlite': {
            const sqliteCfg: SQLiteConnectionConfig = {
                provider: 'sqlite',
                name: cfg.name,
                database: cfg.database ?? ':memory:',
                connectTimeout: baseConnectTimeout,
                requestTimeout: baseRequestTimeout,
                readOnly: Boolean(mssqlOptions?.readOnly),
                busyTimeoutMs:
                    typeof mssqlOptions?.busyTimeoutMs === 'number'
                        ? mssqlOptions.busyTimeoutMs
                        : 5000
            };
            return sqliteCfg;
        }

        case 'mysql': {
            const mysqlCfg: MySqlConnectionConfig = {
                provider: 'mysql',
                name: cfg.name,
                host: cfg.server ?? 'localhost',
                port: cfg.port ?? 3306,
                database: cfg.database ?? '',
                user: cfg.user ?? '',
                password: cfg.password,
                connectTimeout: baseConnectTimeout,
                requestTimeout: baseRequestTimeout,
                ssl: mssqlOptions?.ssl as
                    | boolean
                    | undefined
            };
            return mysqlCfg;
        }

        case 'postgres': {
            const pgCfg: PostgresConnectionConfig = {
                provider: 'postgres',
                name: cfg.name,
                host: cfg.server ?? 'localhost',
                port: cfg.port ?? 5432,
                database: cfg.database ?? '',
                user: cfg.user ?? '',
                password: cfg.password,
                connectTimeout: baseConnectTimeout,
                requestTimeout: baseRequestTimeout,
                ssl: mssqlOptions?.ssl as
                    | boolean
                    | undefined
            };
            return pgCfg;
        }

        default: {
            throw new Error(
                `Provider không được hỗ trợ: ${String(provider)}`
            );
        }
    }
}

/**
 * Chuyển đổi NamedSqlConfig sang định dạng legacy cho mssql (giữ nguyên).
 * Dùng để gọi các hàm cũ của SQL Server khi provider là 'mssql'.
 */
export function toLegacyMssqlConfig(
    cfg: NamedSqlConfig
): NamedSqlConfig {
    return cfg;
}

/**
 * Kiểm tra xem config có phải là provider non-MSSQL hay không.
 */
export function isNonMssqlProvider(
    cfg: NamedSqlConfig
): boolean {
    return resolveProviderType(cfg) !== 'mssql';
}

/**
 * Loại provider nào được hỗ trợ bởi provider abstraction (ngoại trừ mssql legacy).
 */
export const SUPPORTED_PROVIDERS: DatabaseProviderType[] = [
    'mssql',
    'sqlite',
    'mysql',
    'postgres'
];

export type { DatabaseProviderType };
export type {
    MsSqlConnectionConfig,
    MySqlConnectionConfig,
    PostgresConnectionConfig,
    SQLiteConnectionConfig
} from './providers/contracts/providerTypes';
export type { LegacySqlServerConnectionConfig } from './providers/contracts/providerTypes';
