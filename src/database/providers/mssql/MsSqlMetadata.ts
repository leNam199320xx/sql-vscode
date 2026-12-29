import type {
    DatabaseColumnInfo,
    DatabaseForeignKey,
    DatabaseIndexInfo,
    DatabasePrimaryKey,
    DatabaseRoutineInfo,
    DatabaseTableInfo,
    DatabaseViewInfo
} from '../contracts/providerTypes';
import type { IMetadataProvider } from '../contracts/IMetadataProvider';
import type { ColumnSchema, NamedSqlConfig } from '../../types';

import {
    fetchDatabaseList,
    fetchForeignKeyObjects,
    fetchFunctionDefinition,
    fetchIndexObjects,
    fetchPrimaryKeyObjects,
    fetchRoutineObjects,
    fetchSchemaList,
    fetchTableObjects,
    fetchTableSchema,
    fetchViewDefinition,
    fetchViewObjects,
    fetchStoredProcedureDefinition
} from '../../metadataService';

import { toDatabaseError } from './msSqlError';

export class MsSqlMetadata implements IMetadataProvider {
    constructor(private readonly config: NamedSqlConfig) {}

    private qualify(tableName: string, schema?: string): string {
        const parts = tableName.trim().split('.');

        if (parts.length > 1) {
            return tableName;
        }

        return schema
            ? `${schema}.${tableName}`
            : tableName;
    }

    private async run<T>(
        operation: string,
        action: () => Promise<T>
    ): Promise<T> {
        try {
            return await action();
        } catch (error) {
            throw toDatabaseError(error, operation);
        }
    }

    async getDatabases(): Promise<string[]> {
        return this.run(
            'Lấy danh sách database',
            () => fetchDatabaseList(this.config)
        );
    }

    async getSchemas(database?: string): Promise<string[]> {
        return this.run(
            'Lấy danh sách schema',
            () => fetchSchemaList(this.config, database)
        );
    }

    async getTables(database?: string, schema?: string): Promise<DatabaseTableInfo[]> {
        return this.run(
            'Lấy danh sách bảng',
            async () => {
                const tables = await fetchTableObjects(this.config, database, schema);
                return tables.map(table => ({
                    name: table.name,
                    schema: table.schema,
                    type: 'table' as const
                }));
            }
        );
    }

    async getViews(database?: string, schema?: string): Promise<DatabaseViewInfo[]> {
        return this.run(
            'Lấy danh sách view',
            async () => {
                const views = await fetchViewObjects(this.config, database, schema);
                return views.map(view => ({
                    name: view.name,
                    schema: view.schema,
                    type: 'view' as const
                }));
            }
        );
    }

    async getColumns(
        tableName: string,
        schema?: string
    ): Promise<DatabaseColumnInfo[]> {
        const qualified = this.qualify(tableName, schema);

        return this.run(
            `Lấy metadata cột của ${qualified}`,
            async () => {
                const [columns, primaryKeys] = await Promise.all([
                    fetchTableSchema(this.config, qualified),
                    fetchPrimaryKeyObjects(this.config, qualified)
                ]);

                const primaryKeyColumns = new Set(
                    primaryKeys.flatMap(primaryKey =>
                        primaryKey.columns.map(column => column.toLowerCase())
                    )
                );

                return columns.map((column: ColumnSchema) => ({
                    name: column.columnName,
                    dataType: column.dataType,
                    isNullable: column.isNullable,
                    isPrimaryKey: primaryKeyColumns.has(
                        column.columnName.toLowerCase()
                    ),
                    isIdentity: column.isIdentity,
                    isComputed: column.isComputed,
                    isRowVersion: column.isRowVersion,
                    hasDefault: column.hasDefault,
                    isGenerated: Boolean(
                        column.isIdentity ||
                        column.isComputed ||
                        column.isRowVersion
                    )
                }));
            }
        );
    }

    async getPrimaryKeys(
        tableName: string,
        schema?: string
    ): Promise<DatabasePrimaryKey[]> {
        const qualified = this.qualify(tableName, schema);

        return this.run(
            `Lấy primary key của ${qualified}`,
            async () => {
                const primaryKeys = await fetchPrimaryKeyObjects(
                    this.config,
                    qualified
                );

                return primaryKeys.map(primaryKey => ({
                    name: primaryKey.name,
                    columns: primaryKey.columns
                }));
            }
        );
    }

    async getForeignKeys(
        tableName: string,
        schema?: string
    ): Promise<DatabaseForeignKey[]> {
        const qualified = this.qualify(tableName, schema);

        return this.run(
            `Lấy foreign key của ${qualified}`,
            async () => {
                const foreignKeys = await fetchForeignKeyObjects(
                    this.config,
                    qualified
                );

                return foreignKeys.map(foreignKey => ({
                    name: foreignKey.name,
                    columns: foreignKey.columns,
                    referencedSchema: foreignKey.referencedSchema,
                    referencedTable: foreignKey.referencedTable,
                    referencedColumns: foreignKey.referencedColumns
                }));
            }
        );
    }

    async getIndexes(
        tableName: string,
        schema?: string
    ): Promise<DatabaseIndexInfo[]> {
        const qualified = this.qualify(tableName, schema);

        return this.run(
            `Lấy index của ${qualified}`,
            async () => {
                const indexes = await fetchIndexObjects(
                    this.config,
                    qualified
                );

                return indexes.map(index => ({
                    name: index.name,
                    columns: index.columns,
                    isUnique: index.isUnique,
                    isPrimary: index.isPrimary
                }));
            }
        );
    }

    async getStoredProcedures(
        database?: string,
        schema?: string
    ): Promise<DatabaseRoutineInfo[]> {
        return this.run(
            'Lấy danh sách stored procedure',
            async () => {
                const routines = await fetchRoutineObjects(
                    this.config,
                    database,
                    schema,
                    'procedure'
                );

                return routines.map(routine => ({
                    name: routine.name,
                    schema: routine.schema,
                    type: 'procedure' as const
                }));
            }
        );
    }

    async getFunctions(
        database?: string,
        schema?: string
    ): Promise<DatabaseRoutineInfo[]> {
        return this.run(
            'Lấy danh sách function',
            async () => {
                const routines = await fetchRoutineObjects(
                    this.config,
                    database,
                    schema,
                    'function'
                );

                return routines.map(routine => ({
                    name: routine.name,
                    schema: routine.schema,
                    type: 'function' as const
                }));
            }
        );
    }

    async getObjectDefinition(
        objectType: 'table' | 'view' | 'procedure' | 'function',
        name: string,
        schema?: string
    ): Promise<string | null> {
        if (objectType === 'table') {
            return null;
        }

        const qualified = this.qualify(name, schema);

        return this.run(
            `Lấy định nghĩa ${objectType} ${qualified}`,
            async () => {
                switch (objectType) {
                    case 'view':
                        return fetchViewDefinition(this.config, qualified);
                    case 'procedure':
                        return fetchStoredProcedureDefinition(this.config, qualified);
                    case 'function':
                        return fetchFunctionDefinition(this.config, qualified);
                    default:
                        return null;
                }
            }
        );
    }
}