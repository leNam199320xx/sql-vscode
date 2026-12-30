import type {
    DatabaseBatchResult,
    DatabaseColumnInfo,
    DatabaseForeignKey,
    DatabaseIndexInfo,
    DatabasePrimaryKey,
    DatabaseProviderCapabilities,
    DatabaseQueryParameter,
    DatabaseQueryResult,
    DatabaseRoutineInfo,
    DatabaseTableInfo,
    DatabaseViewInfo,
    PostgresConnectionConfig,
    QualifiedObjectName,
    TransactionOptions
} from '../contracts/providerTypes';
import type { IDatabaseProvider } from '../contracts/IDatabaseProvider';
import type { CrudOptions, CrudResult } from '../contracts/ICrudProvider';
import type { ITransaction } from '../contracts/ITransaction';
import { toDatabaseError } from '../common/errors';

import { PostgresConnection } from './PostgresConnection';
import { PostgresMetadata } from './PostgresMetadata';
import { PostgresCrud } from './PostgresCrud';
import { PostgresTransaction } from './PostgresTransaction';

type Row = Record<string, unknown>;

interface QueryOutput {
    columns: string[];
    rows: Row[];
    rowsAffected: number;
}

const isolationLevels: Record<string, string> = {
    readuncommitted: 'READ UNCOMMITTED',
    readcommitted: 'READ COMMITTED',
    repeatableread: 'REPEATABLE READ',
    serializable: 'SERIALIZABLE',
    snapshot: 'SERIALIZABLE'
};

export class PostgresProvider implements IDatabaseProvider {
    readonly type = 'postgres' as const;

    readonly capabilities: DatabaseProviderCapabilities = {
        multipleResultSets: false,
        transactions: true,
        storedProcedures: true,
        functions: true,
        schemas: true,
        views: true,
        materializedViews: false,
        returningClause: true,
        parameterizedQueries: true,
        connectionPooling: false,
        streaming: false,
        cancellation: false,
        batchMode: false
    };

    private readonly connection: PostgresConnection;
    private readonly metadata: PostgresMetadata;
    private readonly crud: PostgresCrud;

    constructor(config: PostgresConnectionConfig) {
        this.connection = new PostgresConnection(config);
        this.metadata = new PostgresMetadata(config, this.connection);
        this.crud = new PostgresCrud(config, this.connection, this.metadata);
    }

    async connect(): Promise<void> {
        await this.connection.connect();
    }

    async disconnect(): Promise<void> {
        await this.connection.disconnect();
    }

    async testConnection(): Promise<boolean> {
        return this.connection.testConnection();
    }

    private async run(
        query: string,
        parameters?: DatabaseQueryParameter[]
    ): Promise<QueryOutput> {
        const values = (parameters ?? []).map(parameter => parameter.value);
        const result = await this.connection.getClient().query({
            text: query,
            values
        });

        return {
            columns: result.fields.map(field => field.name),
            rows: result.rows as Row[],
            rowsAffected: result.rowCount ?? result.rows.length
        };
    }

    async execute(
        query: string,
        parameters?: DatabaseQueryParameter[]
    ): Promise<DatabaseQueryResult> {
        try {
            const result = await this.run(query, parameters);
            return {
                columns: result.columns,
                rows: result.rows,
                rowsAffected: result.rowsAffected
            };
        } catch (error) {
            throw toDatabaseError(error, 'Execute query', 'QUERY_FAILED', 'postgres');
        }
    }

    async executeWithResultSets(
        query: string,
        parameters?: DatabaseQueryParameter[]
    ): Promise<DatabaseBatchResult> {
        try {
            const result = await this.run(query, parameters);
            return {
                resultSets: [{
                    columns: result.columns,
                    rows: result.rows,
                    rowsAffected: result.rowsAffected
                }],
                rowsAffected: [result.rowsAffected],
                isMultiResult: false
            };
        } catch (error) {
            throw toDatabaseError(error, 'Execute query', 'QUERY_FAILED', 'postgres');
        }
    }

    async beginTransaction(
        options?: TransactionOptions
    ): Promise<ITransaction> {
        const isolation = options?.isolationLevel?.trim().toLowerCase();

        if (isolation && !isolationLevels[isolation]) {
            throw toDatabaseError(
                new Error(`Unsupported isolation level: ${options?.isolationLevel}`),
                'BEGIN TRANSACTION',
                'TRANSACTION_FAILED',
                'postgres'
            );
        }

        const client = this.connection.getClient();
        const isolationClause = isolation
            ? ` ISOLATION LEVEL ${isolationLevels[isolation]}`
            : '';

        try {
            await client.query(`BEGIN${isolationClause}`);
            return new PostgresTransaction(
                client,
                () => this.connection.discardClient(client)
            );
        } catch (error) {
            await this.connection.discardClient(client);
            throw toDatabaseError(
                error,
                'BEGIN TRANSACTION',
                'TRANSACTION_FAILED',
                'postgres'
            );
        }
    }

    getDatabases(): Promise<string[]> {
        return this.metadata.getDatabases();
    }

    getSchemas(database?: string): Promise<string[]> {
        return this.metadata.getSchemas(database);
    }

    getTables(database?: string, schema?: string): Promise<DatabaseTableInfo[]> {
        return this.metadata.getTables(database, schema);
    }

    getViews(database?: string, schema?: string): Promise<DatabaseViewInfo[]> {
        return this.metadata.getViews(database, schema);
    }

    getColumns(
        tableName: string,
        schema?: string
    ): Promise<DatabaseColumnInfo[]> {
        return this.metadata.getColumns(tableName, schema);
    }

    getPrimaryKeys(
        tableName: string,
        schema?: string
    ): Promise<DatabasePrimaryKey[]> {
        return this.metadata.getPrimaryKeys(tableName, schema);
    }

    getForeignKeys(
        tableName: string,
        schema?: string
    ): Promise<DatabaseForeignKey[]> {
        return this.metadata.getForeignKeys(tableName, schema);
    }

    getIndexes(
        tableName: string,
        schema?: string
    ): Promise<DatabaseIndexInfo[]> {
        return this.metadata.getIndexes(tableName, schema);
    }

    getStoredProcedures(
        database?: string,
        schema?: string
    ): Promise<DatabaseRoutineInfo[]> {
        return this.metadata.getStoredProcedures(database, schema);
    }

    getFunctions(
        database?: string,
        schema?: string
    ): Promise<DatabaseRoutineInfo[]> {
        return this.metadata.getFunctions(database, schema);
    }

    getObjectDefinition(
        objectType: 'table' | 'view' | 'procedure' | 'function',
        name: string,
        schema?: string
    ): Promise<string | null> {
        return this.metadata.getObjectDefinition(objectType, name, schema);
    }

    insert(
        table: QualifiedObjectName,
        data: Record<string, unknown>,
        options?: CrudOptions
    ): Promise<CrudResult> {
        return this.crud.insert(table, data, options);
    }

    update(
        table: QualifiedObjectName,
        data: Record<string, unknown>,
        where: Record<string, unknown>,
        options?: CrudOptions
    ): Promise<CrudResult> {
        return this.crud.update(table, data, where, options);
    }

    delete(
        table: QualifiedObjectName,
        where: Record<string, unknown>,
        options?: CrudOptions
    ): Promise<CrudResult> {
        return this.crud.delete(table, where, options);
    }
}