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
    MySqlConnectionConfig,
    QualifiedObjectName,
    TransactionOptions
} from '../contracts/providerTypes';
import type { CrudOptions, CrudResult } from '../contracts/ICrudProvider';
import type { ITransaction } from '../contracts/ITransaction';
import { toDatabaseError } from '../common/errors';

import { MySqlConnection } from './MySqlConnection';
import { MySqlMetadata } from './MySqlMetadata';
import { MySqlCrud } from './MySqlCrud';
import { MySqlTransaction } from './MySqlTransaction';

type Row = Record<string, unknown>;

interface QueryOutput {
    columns: string[];
    rows: Row[];
    rowsAffected: number;
}

export class MySqlProvider {
    readonly type = 'mysql' as const;

    readonly capabilities: DatabaseProviderCapabilities = {
        multipleResultSets: false,
        transactions: true,
        storedProcedures: true,
        functions: true,
        schemas: true,
        views: true,
        materializedViews: false,
        returningClause: false,
        parameterizedQueries: true,
        connectionPooling: false,
        streaming: false,
        cancellation: false,
        batchMode: false
    };

    private readonly connection: MySqlConnection;
    private readonly metadata: MySqlMetadata;
    private readonly crud: MySqlCrud;

    constructor(config: MySqlConnectionConfig) {
        this.connection = new MySqlConnection(config);
        this.metadata = new MySqlMetadata(config, this.connection);
        this.crud = new MySqlCrud(config, this.connection, this.metadata);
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
        const pool = this.connection.getPool();
        const [result, fields] = values.length > 0
            ? await pool.execute(query, values as any[])
            : await pool.query(query);

        if (Array.isArray(result)) {
            const rows = result as Row[];

            return {
                columns: fields?.map(field => field.name) ??
                    (rows[0] ? Object.keys(rows[0]) : []),
                rows,
                rowsAffected: rows.length
            };
        }

        return {
            columns: [],
            rows: [],
            rowsAffected: (result as { affectedRows: number }).affectedRows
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
            throw toDatabaseError(error, 'Execute query', 'QUERY_FAILED', 'mysql');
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
            throw toDatabaseError(error, 'Execute query', 'QUERY_FAILED', 'mysql');
        }
    }

    async beginTransaction(
        options?: TransactionOptions
    ): Promise<ITransaction> {
        void options;

        try {
            const connection = await this.connection.getConnection();

            try {
                await connection.query('BEGIN');
            } catch (error) {
                connection.release();
                throw toDatabaseError(
                    error,
                    'BEGIN TRANSACTION',
                    'TRANSACTION_FAILED',
                    'mysql'
                );
            }

            return new MySqlTransaction(connection);
        } catch (error) {
            if (error instanceof Error && error.message.startsWith('BEGIN TRANSACTION')) {
                throw error;
            }

            throw toDatabaseError(
                error,
                'BEGIN TRANSACTION',
                'TRANSACTION_FAILED',
                'mysql'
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