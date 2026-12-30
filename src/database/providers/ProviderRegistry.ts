
import type { IDatabaseProvider } from './contracts/IDatabaseProvider';
import type {
    DatabaseConnectionConfig,
    DatabaseProviderType
} from './contracts/providerTypes';

type ProviderConstructor = new (
    config: DatabaseConnectionConfig
) => IDatabaseProvider;

type ProviderFactory = (
    config: DatabaseConnectionConfig
) => IDatabaseProvider;

const registry = new Map<DatabaseProviderType, ProviderFactory>();

function registerFactory(
    type: DatabaseProviderType,
    factory: ProviderFactory
): void {
    if (registry.has(type)) {
        throw new Error(`Provider "${type}" is already registered.`);
    }

    registry.set(type, factory);
}

export const ProviderRegistry = {
    register(
        type: DatabaseProviderType,
        ctor: ProviderConstructor
    ): void {
        registerFactory(type, config => new ctor(config));
    },

    registerFactory,

    create(
        type: DatabaseProviderType,
        config: DatabaseConnectionConfig
    ): IDatabaseProvider {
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
