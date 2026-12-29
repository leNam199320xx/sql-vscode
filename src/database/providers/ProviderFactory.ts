import { ProviderRegistry } from './ProviderRegistry';
import { MsSqlProvider } from './mssql/MsSqlProvider';
import { MySqlProvider } from './mysql/MySqlProvider';
import { PostgresProvider } from './postgres/PostgresProvider';
import { SqliteProvider } from './sqlite/SqliteProvider';
import { toNamedSqlConfig } from './mssql/msSqlConfig';
import type { DatabaseConnectionConfig, DatabaseProviderType } from './contracts/providerTypes';
import type { IDatabaseProvider } from './contracts/IDatabaseProvider';

ProviderRegistry.registerFactory('mssql', (config: DatabaseConnectionConfig) => {
    if (config.provider !== 'mssql') {
        throw new Error(`Expected SQL Server config, got "${config.provider}".`);
    }

    return new MsSqlProvider(toNamedSqlConfig(config));
});

ProviderRegistry.registerFactory('sqlite', (config: DatabaseConnectionConfig) => {
    if (config.provider !== 'sqlite') {
        throw new Error(`Expected SQLite config, got "${config.provider}".`);
    }

    return new SqliteProvider(config);
});

ProviderRegistry.registerFactory('mysql', (config: DatabaseConnectionConfig) => {
    if (config.provider !== 'mysql') {
        throw new Error(`Expected MySQL config, got "${config.provider}".`);
    }

    return new MySqlProvider(config);
});

ProviderRegistry.registerFactory('postgres', (config: DatabaseConnectionConfig) => {
    if (config.provider !== 'postgres') {
        throw new Error(`Expected PostgreSQL config, got "${config.provider}".`);
    }

    return new PostgresProvider(config);
});

export function createProvider(config: DatabaseConnectionConfig): IDatabaseProvider {
    if (!ProviderRegistry.has(config.provider)) {
        throw new Error(`Provider "${config.provider}" has not been registered.`);
    }
    return ProviderRegistry.create(config.provider, config);
}

export function createProviderForType(
    type: DatabaseProviderType,
    config: DatabaseConnectionConfig
): IDatabaseProvider {
    if (config.provider !== type) {
        throw new Error(`Config provider "${config.provider}" does not match requested type "${type}".`);
    }
    return createProvider(config);
}

export function getRegisteredProviderTypes(): DatabaseProviderType[] {
    return ProviderRegistry.registeredTypes();
}