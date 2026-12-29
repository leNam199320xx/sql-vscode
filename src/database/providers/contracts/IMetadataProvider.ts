import type {
    DatabaseColumnInfo,
    DatabaseForeignKey,
    DatabaseIndexInfo,
    DatabasePrimaryKey,
    DatabaseRoutineInfo,
    DatabaseTableInfo,
    DatabaseViewInfo
} from './providerTypes';

export interface IMetadataProvider {
    getDatabases(): Promise<string[]>;
    getSchemas(database?: string): Promise<string[]>;
    getTables(database?: string, schema?: string): Promise<DatabaseTableInfo[]>;
    getViews(database?: string, schema?: string): Promise<DatabaseViewInfo[]>;
    getColumns(tableName: string, schema?: string): Promise<DatabaseColumnInfo[]>;
    getPrimaryKeys(tableName: string, schema?: string): Promise<DatabasePrimaryKey[]>;
    getForeignKeys(tableName: string, schema?: string): Promise<DatabaseForeignKey[]>;
    getIndexes(tableName: string, schema?: string): Promise<DatabaseIndexInfo[]>;
    getStoredProcedures(database?: string, schema?: string): Promise<DatabaseRoutineInfo[]>;
    getFunctions(database?: string, schema?: string): Promise<DatabaseRoutineInfo[]>;
    getObjectDefinition(
        objectType: 'table' | 'view' | 'procedure' | 'function',
        name: string,
        schema?: string
    ): Promise<string | null>;
}