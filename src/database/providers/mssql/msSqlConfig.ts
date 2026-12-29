import type { NamedSqlConfig } from '../../types';
import type { MsSqlConnectionConfig } from '../contracts/providerTypes';

interface LegacyOptions {
    encrypt?: boolean;
    trustServerCertificate?: boolean;
    enableArithAbort?: boolean;
    [key: string]: unknown;
}

export function toNamedSqlConfig(
    config: NamedSqlConfig | MsSqlConnectionConfig
): NamedSqlConfig {
    const source = config as NamedSqlConfig;
    const options = (source.options ?? {}) as LegacyOptions;

    return {
        ...source,
        name: config.name,
        server: config.server,
        port: config.port ?? 1433,
        database: config.database,
        user: config.user,
        password: config.password,
        options: {
            ...options,
            encrypt: options.encrypt,
            trustServerCertificate: options.trustServerCertificate,
            enableArithAbort: options.enableArithAbort
        }
    } as unknown as NamedSqlConfig;
}