import type { IDatabaseProvider } from './contracts/IDatabaseProvider';
import type { DatabaseConnectionConfig, DatabaseProviderType } from './contracts/providerTypes';

type ProviderConstructor = new (config: DatabaseConnectionConfig) => IDatabaseProvider;
type ProviderFactory = (config: DatabaseConnectionConfig) => IDatabaseProvider;

const registry = new Map<DatabaseProviderType, ProviderFactory>();

export const ProviderRegistry = {
    register(type: DatabaseProviderType, ctor: ProviderConstructor): void {
        registry.set(type, (config) => new ctor(config));
    },

    registerFactory(type: DatabaseProviderType, factory: ProviderFactory): void {
        registry.set(type, factory);
    },

    create(type: DatabaseProviderType, config: DatabaseConnectionConfig): IDatabaseProvider {
        const factory = registry.get(type);
        if (!factory) {
            throw new Error(`Unknown provider: ${type}`);
        }
        return factory(config);
    },

    has(type: DatabaseProviderType): boolean {
        return registry.has(type);
    },

    registeredTypes(): DatabaseProviderType[] {
        return [...registry.keys()];
    }
};