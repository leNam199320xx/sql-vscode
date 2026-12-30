import type { IDatabaseProvider } from '../contracts/IDatabaseProvider';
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
    QualifiedObjectName,
    SQLiteConnectionConfig,
    TransactionOptions
} from '../contracts/providerTypes';
import type { CrudOptions, CrudResult } from '../contracts/ICrudProvider';
import type { ITransaction } from '../contracts/ITransaction';
import { toDatabaseError } from '../common/errors';

import { SqliteConnection } from './SqliteConnection';
import { SqliteMetadata } from './SqliteMetadata';
import { SqliteCrud } from './SqliteCrud';
import { SqliteTransaction } from './SqliteTransaction';
import { bindSqliteValue } from './sqliteBinding';

type Row = Record<string, unknown>;

export class SqliteProvider implements IDatabaseProvider {
    readonly type = 'sqlite' as const;

    readonly capabilities: DatabaseProviderCapabilities = {
        multipleResultSets: false,
        transactions: true,
        storedProcedures: false,
        functions: false,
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

    private readonly connection: SqliteConnection;
    private readonly metadata: SqliteMetadata;
    private readonly crud: SqliteCrud;

    constructor(config: SQLiteConnectionConfig) {
        this.connection = new SqliteConnection(config);
        this.metadata = new SqliteMetadata(config, this.connection);
        this.crud = new SqliteCrud(config, this.connection, this.metadata);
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

    private run(
        query: string,
        parameters?: DatabaseQueryParameter[]
    ): { columns: string[]; rows: Row[]; rowsAffected: number } {
        const statement = this.connection.getDatabase().prepare(query);
        const values = (parameters ?? []).map(parameter =>
            bindSqliteValue(parameter.value)
        );

        const hasReturning = /\bRETURNING\b/i.test(query);

        if (statement.reader || hasReturning) {
            const rows = statement.all(...values) as Row[];
            return {
                columns: statement.columns().map(column => column.name),
                rows,
                rowsAffected: rows.length
            };
        }

        const result = statement.run(...values);
        return {
            columns: [],
            rows: [],
            rowsAffected: result.changes
        };
    }

    async execute(
        query: string,
        parameters?: DatabaseQueryParameter[]
    ): Promise<DatabaseQueryResult> {
        try {
            const result = this.run(query, parameters);
            return {
                columns: result.columns,
                rows: result.rows,
                rowsAffected: result.rowsAffected
            };
        } catch (error) {
            throw toDatabaseError(error, 'Execute query', 'QUERY_FAILED', 'sqlite');
        }
    }

    async executeWithResultSets(
        query: string,
        parameters?: DatabaseQueryParameter[]
    ): Promise<DatabaseBatchResult> {
        try {
            const result = this.run(query, parameters);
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
            throw toDatabaseError(error, 'Execute query', 'QUERY_FAILED', 'sqlite');
        }
    }

    async beginTransaction(
        options?: TransactionOptions
    ): Promise<ITransaction> {
        try {
            if (options?.isolationLevel) {
                throw new Error(
                    `SQLite does not support configuring transaction isolation level: ${options.isolationLevel}`
                );
            }

            const db = this.connection.getDatabase();

            // CRUD transaction luôn có ghi: lấy write reservation ngay từ đầu,
            // tránh deferred transaction nâng cấp từ read sang write rồi SQLITE_BUSY.
            db.exec('BEGIN IMMEDIATE');

            return new SqliteTransaction(
                db,
                () => this.connection.discardDatabase(db)
            );
        } catch (error) {
            throw toDatabaseError(
                error,
                'BEGIN TRANSACTION',
                'TRANSACTION_FAILED',
                'sqlite'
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