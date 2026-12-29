import * as sql from 'mssql';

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
    MsSqlConnectionConfig,
    QualifiedObjectName,
    TransactionOptions
} from '../contracts/providerTypes';
import { DatabaseError } from '../contracts/providerTypes';
import type { CrudOptions, CrudResult } from '../contracts/ICrudProvider';
import type { ITransaction } from '../contracts/ITransaction';
import type { NamedSqlConfig } from '../../types';

import { executeCustomSqlWithResultSets } from '../../queryService';
import { executeDirectWithResultSets, executeParameterizedWithResultSets } from '../../query/parameterizedExecution';
import {
    normalizeQuery,
    shouldAutoPaginate,
    splitGoBatches
} from '../../query/queryHelpers';

import { MsSqlConnection } from './MsSqlConnection';
import { MsSqlMetadata } from './MsSqlMetadata';
import { MsSqlCrud } from './MsSqlCrud';
import { MsSqlTransaction } from './MsSqlTransaction';
import { toNamedSqlConfig } from './msSqlConfig';
import { toDatabaseError } from '../common/errors';

const isolationLevels: Record<string, number> = {
    readuncommitted: sql.ISOLATION_LEVEL.READ_UNCOMMITTED,
    readcommitted: sql.ISOLATION_LEVEL.READ_COMMITTED,
    repeatableread: sql.ISOLATION_LEVEL.REPEATABLE_READ,
    serializable: sql.ISOLATION_LEVEL.SERIALIZABLE,
    snapshot: sql.ISOLATION_LEVEL.SNAPSHOT
};

export class MsSqlProvider implements IDatabaseProvider {
    readonly type = 'mssql' as const;

    readonly capabilities: DatabaseProviderCapabilities = {
        multipleResultSets: true,
        transactions: true,
        storedProcedures: true,
        functions: true,
        schemas: true,
        views: true,
        materializedViews: false,
        returningClause: false,
        parameterizedQueries: true,
        connectionPooling: true,
        streaming: false,
        cancellation: false,
        batchMode: true
    };

    private readonly legacyConfig: NamedSqlConfig;
    private readonly connection: MsSqlConnection;
    private readonly metadata: MsSqlMetadata;
    private readonly crud: MsSqlCrud;

    constructor(config: NamedSqlConfig | MsSqlConnectionConfig) {
        this.legacyConfig = toNamedSqlConfig(config);
        this.connection = new MsSqlConnection(this.legacyConfig);
        this.metadata = new MsSqlMetadata(this.legacyConfig);
        this.crud = new MsSqlCrud(this.legacyConfig);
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

    async execute(
        query: string,
        parameters?: DatabaseQueryParameter[]
    ): Promise<DatabaseQueryResult> {
        const batch = await this.executeWithResultSets(query, parameters);

        return batch.resultSets[0] ?? {
            columns: [],
            rows: [],
            rowsAffected: batch.rowsAffected.reduce(
                (total, value) => total + value,
                0
            )
        };
    }

    async executeWithResultSets(
        query: string,
        parameters?: DatabaseQueryParameter[]
    ): Promise<DatabaseBatchResult> {
        try {
            const batches = splitGoBatches(query);
            const hasMultipleBatches =
                batches.length > 1 || (batches[0]?.repeat ?? 1) > 1;

            if (parameters && parameters.length > 0) {
                if (hasMultipleBatches) {
                    throw new DatabaseError(
                        'Parameterized GO batches are not supported.',
                        'NOT_SUPPORTED',
                        { provider: 'mssql' }
                    );
                }

                return await executeParameterizedWithResultSets(
                    this.legacyConfig,
                    query,
                    parameters
                );
            }

            if (
                !hasMultipleBatches &&
                shouldAutoPaginate(normalizeQuery(query))
            ) {
                return await executeDirectWithResultSets(
                    this.legacyConfig,
                    query
                );
            }

            const result = await executeCustomSqlWithResultSets(
                this.legacyConfig,
                query,
                1,
                100
            );

            return {
                resultSets: result.resultSets.map(resultSet => ({
                    columns: resultSet.columns,
                    rows: resultSet.rows as Record<string, unknown>[],
                    rowsAffected: resultSet.rowCount
                })),
                rowsAffected: result.rowsAffected,
                isMultiResult: result.isMultiResult
            };
        } catch (error) {
            throw toDatabaseError(error, 'Execute query');
        }
    }

    async beginTransaction(
        options?: TransactionOptions
    ): Promise<ITransaction> {
        try {
            const pool = await this.connection.getPool();
            const transaction = new sql.Transaction(pool);

            if (options?.isolationLevel) {
                const level = isolationLevels[
                    options.isolationLevel.trim().toLowerCase()
                ];

                if (!level) {
                    throw new DatabaseError(
                        `Unsupported isolation level: ${options.isolationLevel}`,
                        'NOT_SUPPORTED',
                        { provider: 'mssql' }
                    );
                }

                transaction.isolationLevel = level;
            }

            await transaction.begin();

            return new MsSqlTransaction(transaction);
        } catch (error) {
            if (error instanceof DatabaseError) {
                throw error;
            }

            throw toDatabaseError(
                error,
                'BEGIN TRANSACTION',
                'TRANSACTION_FAILED'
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