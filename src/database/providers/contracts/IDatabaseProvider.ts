import type { DatabaseProviderCapabilities, DatabaseProviderType, DatabaseQueryParameter, DatabaseQueryResult, TransactionOptions } from './providerTypes';
import type { IConnection } from './IConnection';
import type { IQueryExecutor } from './IQueryExecutor';
import type { IMetadataProvider } from './IMetadataProvider';
import type { ICrudProvider } from './ICrudProvider';
import type { ITransaction } from './ITransaction';

export interface IDatabaseProvider extends IConnection, IQueryExecutor, IMetadataProvider, ICrudProvider {
    readonly type: DatabaseProviderType;
    readonly capabilities: DatabaseProviderCapabilities;
    beginTransaction(options?: TransactionOptions): Promise<ITransaction>;
}