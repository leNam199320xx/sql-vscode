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
import type { MySqlConnectionConfig } from '../contracts/providerTypes';
import { toDatabaseError } from '../common/errors';
import type { MySqlConnection } from './MySqlConnection';

interface ColumnRow {
    column_name: string;
    data_type: string;
    column_type: string;
    is_nullable: string;
    column_default: string | null;
    ordinal_position: number;
    character_maximum_length: number | null;
    numeric_precision: number | null;
    numeric_scale: number | null;
    generation_expression: string;
    extra: string;
}

interface ForeignKeyRow {
    constraint_name: string;
    column_name: string;
    ordinal_position: number;
    referenced_table_schema: string;
    referenced_table_name: string;
    referenced_column_name: string;
}

interface IndexRow {
    index_name: string;
    non_unique: number;
    column_name: string | null;
    seq_in_index: number;
}

interface RoutineRow {
    routine_name: string;
    routine_schema: string;
    routine_type: string;
    routine_definition: string | null;
}

interface TableRow {
    name: string;
    type: string;
}

export class MySqlMetadata implements IMetadataProvider {
    constructor(
        private readonly config: MySqlConnectionConfig,
        private readonly connection: MySqlConnection
    ) { }

    private async run<T>(
        operation: string,
        action: () => Promise<T>
    ): Promise<T> {
        try {
            return await action();
        } catch (error) {
            throw toDatabaseError(error, operation, 'QUERY_FAILED', 'mysql');
        }
    }

    private resolve(
        tableName: string,
        schema?: string
    ): { schema: string; name: string } {
        const parts = tableName.trim().split('.');

        if (parts.length === 1) {
            return {
                schema: schema ?? this.config.database,
                name: parts[0]
            };
        }

        if (parts.length === 2) {
            return {
                schema: parts[0],
                name: parts[1]
            };
        }

        if (parts.length === 3) {
            return {
                schema: parts[1],
                name: parts[2]
            };
        }

        throw new Error(`Invalid table name: ${tableName}`);
    }

    private async query<T>(
        sql: string,
        values: unknown[]
    ): Promise<T[]> {
        const [rows] = await this.connection.getPool().query(sql, values);
        return rows as T[];
    }

    async getDatabases(): Promise<string[]> {
        return this.run(
            'List databases',
            async () => this.query<{ schema_name: string }>(
                `SELECT schema_name
                 FROM information_schema.schemata
                 WHERE schema_name NOT IN ('information_schema', 'mysql', 'performance_schema', 'sys')
                 ORDER BY schema_name`,
                []
            ).then(rows => rows.map(row => row.schema_name))
        );
    }

    async getSchemas(database?: string): Promise<string[]> {
        return this.run(
            'List schemas',
            async () => this.query<{ schema_name: string }>(
                `SELECT schema_name
                 FROM information_schema.schemata
                 WHERE schema_name NOT IN ('information_schema', 'mysql', 'performance_schema', 'sys')
                 ORDER BY schema_name`,
                []
            ).then(rows => rows.map(row => row.schema_name))
        );
    }

    async getTables(database?: string, schema?: string): Promise<DatabaseTableInfo[]> {
        const effectiveSchema = schema ?? database ?? this.config.database;

        return this.run(
            'List tables',
            async () => {
                const rows = await this.query<TableRow>(
                    `SELECT table_name AS name, table_type AS type
                     FROM information_schema.tables
                     WHERE table_schema = ?
                       AND table_type = 'BASE TABLE'
                     ORDER BY table_name`,
                    [effectiveSchema]
                );

                return rows.map(row => ({
                    name: row.name,
                    schema: effectiveSchema,
                    type: 'table' as const
                }));
            }
        );
    }

    async getViews(database?: string, schema?: string): Promise<DatabaseViewInfo[]> {
        const effectiveSchema = schema ?? database ?? this.config.database;

        return this.run(
            'List views',
            async () => {
                const rows = await this.query<TableRow>(
                    `SELECT table_name AS name, table_type AS type
                     FROM information_schema.tables
                     WHERE table_schema = ?
                       AND table_type = 'VIEW'
                     ORDER BY table_name`,
                    [effectiveSchema]
                );

                return rows.map(row => ({
                    name: row.name,
                    schema: effectiveSchema,
                    type: 'view' as const
                }));
            }
        );
    }

    async getColumns(
        tableName: string,
        schema?: string
    ): Promise<DatabaseColumnInfo[]> {
        const { schema: tableSchema, name } = this.resolve(tableName, schema);

        return this.run(
            `Get columns for ${tableSchema}.${name}`,
            async () => {
                const [rows, primaryKeys] = await Promise.all([
                    this.query<ColumnRow>(
                        `SELECT column_name,
                                data_type,
                                column_type,
                                is_nullable,
                                column_default,
                                ordinal_position,
                                character_maximum_length,
                                numeric_precision,
                                numeric_scale,
                                generation_expression,
                                extra
                         FROM information_schema.columns
                         WHERE table_schema = ?
                           AND table_name = ?
                         ORDER BY ordinal_position`,
                        [tableSchema, name]
                    ),
                    this.getPrimaryKeys(name, tableSchema)
                ]);

                const primaryKeyColumns = new Set(
                    primaryKeys.flatMap(primaryKey =>
                        primaryKey.columns.map(column => column.toLowerCase())
                    )
                );
                return rows.map(row => {
                    const extra = (row.extra ?? '').toLowerCase();
                    const generationExpression = row.generation_expression ?? '';

                    const generated =
                        generationExpression.trim().length > 0 ||
                        extra.includes('generated');

                    return {
                        name: row.column_name,
                        dataType: row.data_type,
                        isNullable: row.is_nullable === 'YES',
                        isPrimaryKey: primaryKeyColumns.has(
                            row.column_name.toLowerCase()
                        ),
                        ordinalPosition: row.ordinal_position,
                        isIdentity: extra.includes('auto_increment'),
                        isComputed: generated,
                        isRowVersion: false,
                        hasDefault: row.column_default !== null,
                        defaultValue: row.column_default,
                        maxLength: row.character_maximum_length,
                        precision: row.numeric_precision,
                        scale: row.numeric_scale,
                        isGenerated: generated
                    };
                });
            }
        );
    }

    async getPrimaryKeys(
        tableName: string,
        schema?: string
    ): Promise<DatabasePrimaryKey[]> {
        const { schema: tableSchema, name } = this.resolve(tableName, schema);

        return this.run(
            `Get primary key for ${tableSchema}.${name}`,
            async () => {
                const rows = await this.query<{
                    constraint_name: string;
                    column_name: string;
                    ordinal_position: number;
                }>(
                    `SELECT tc.constraint_name,
                            kcu.column_name,
                            kcu.ordinal_position
                     FROM information_schema.table_constraints tc
                     JOIN information_schema.key_column_usage kcu
                       ON kcu.constraint_schema = tc.constraint_schema
                      AND kcu.constraint_name = tc.constraint_name
                      AND kcu.table_schema = tc.table_schema
                      AND kcu.table_name = tc.table_name
                     WHERE tc.constraint_type = 'PRIMARY KEY'
                       AND tc.table_schema = ?
                       AND tc.table_name = ?
                     ORDER BY kcu.ordinal_position`,
                    [tableSchema, name]
                );

                if (rows.length === 0) {
                    return [];
                }

                return [{
                    name: rows[0].constraint_name,
                    columns: rows.map(row => row.column_name)
                }];
            }
        );
    }

    async getForeignKeys(
        tableName: string,
        schema?: string
    ): Promise<DatabaseForeignKey[]> {
        const { schema: tableSchema, name } = this.resolve(tableName, schema);

        return this.run(
            `Get foreign keys for ${tableSchema}.${name}`,
            async () => {
                const rows = await this.query<ForeignKeyRow>(
                    `SELECT constraint_name,
                            column_name,
                            ordinal_position,
                            referenced_table_schema,
                            referenced_table_name,
                            referenced_column_name
                     FROM information_schema.key_column_usage
                     WHERE table_schema = ?
                       AND table_name = ?
                       AND referenced_table_name IS NOT NULL
                     ORDER BY constraint_name, ordinal_position`,
                    [tableSchema, name]
                );

                const grouped = new Map<string, {
                    name: string;
                    columns: string[];
                    referencedSchema: string;
                    referencedTable: string;
                    referencedColumns: string[];
                }>();

                for (const row of rows) {
                    let foreignKey = grouped.get(row.constraint_name);

                    if (!foreignKey) {
                        foreignKey = {
                            name: row.constraint_name,
                            columns: [],
                            referencedSchema: row.referenced_table_schema,
                            referencedTable: row.referenced_table_name,
                            referencedColumns: []
                        };
                        grouped.set(row.constraint_name, foreignKey);
                    }

                    foreignKey.columns.push(row.column_name);
                    foreignKey.referencedColumns.push(row.referenced_column_name);
                }

                return Array.from(grouped.values()).map(foreignKey => ({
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
        const { schema: tableSchema, name } = this.resolve(tableName, schema);

        return this.run(
            `Get indexes for ${tableSchema}.${name}`,
            async () => {
                const rows = await this.query<IndexRow>(
                    `SELECT index_name,
                            non_unique,
                            column_name,
                            seq_in_index
                     FROM information_schema.statistics
                     WHERE table_schema = ?
                       AND table_name = ?
                     ORDER BY index_name, seq_in_index`,
                    [tableSchema, name]
                );

                const grouped = new Map<string, {
                    name: string;
                    columns: string[];
                    isUnique: boolean;
                    isPrimary: boolean;
                }>();

                for (const row of rows) {
                    if (row.column_name === null) {
                        continue;
                    }

                    let index = grouped.get(row.index_name);

                    if (!index) {
                        index = {
                            name: row.index_name,
                            columns: [],
                            isUnique: row.non_unique === 0,
                            isPrimary: row.index_name === 'PRIMARY'
                        };
                        grouped.set(row.index_name, index);
                    }

                    index.columns.push(row.column_name);
                }

                return Array.from(grouped.values()).map(index => ({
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
        const effectiveSchema = schema ?? database ?? this.config.database;

        return this.run(
            'List stored procedures',
            async () => {
                const rows = await this.query<RoutineRow>(
                    `SELECT routine_name,
                            routine_schema,
                            routine_type,
                            routine_definition
                     FROM information_schema.routines
                     WHERE routine_schema = ?
                       AND routine_type = 'PROCEDURE'
                     ORDER BY routine_name`,
                    [effectiveSchema]
                );

                return rows.map(row => ({
                    name: row.routine_name,
                    schema: row.routine_schema,
                    type: 'procedure' as const,
                    definition: row.routine_definition
                }));
            }
        );
    }

    async getFunctions(
        database?: string,
        schema?: string
    ): Promise<DatabaseRoutineInfo[]> {
        const effectiveSchema = schema ?? database ?? this.config.database;

        return this.run(
            'List functions',
            async () => {
                const rows = await this.query<RoutineRow>(
                    `SELECT routine_name,
                            routine_schema,
                            routine_type,
                            routine_definition
                     FROM information_schema.routines
                     WHERE routine_schema = ?
                       AND routine_type = 'FUNCTION'
                     ORDER BY routine_name`,
                    [effectiveSchema]
                );

                return rows.map(row => ({
                    name: row.routine_name,
                    schema: row.routine_schema,
                    type: 'function' as const,
                    definition: row.routine_definition
                }));
            }
        );
    }

    async getObjectDefinition(
        objectType: 'table' | 'view' | 'procedure' | 'function',
        name: string,
        schema?: string
    ): Promise<string | null> {
        const { schema: objectSchema, name: objectName } =
            this.resolve(name, schema);

        if (objectType === 'table') {
            return null;
        }

        return this.run(
            `Get ${objectType} definition for ${objectSchema}.${objectName}`,
            async () => {
                if (objectType === 'view') {
                    const rows = await this.query<{ view_definition: string | null }>(
                        `SELECT view_definition
                         FROM information_schema.views
                         WHERE table_schema = ?
                           AND table_name = ?`,
                        [objectSchema, objectName]
                    );

                    return rows[0]?.view_definition ?? null;
                }

                const rows = await this.query<RoutineRow>(
                    `SELECT routine_definition
                     FROM information_schema.routines
                     WHERE routine_schema = ?
                       AND routine_name = ?
                       AND routine_type = ?`,
                    [
                        objectSchema,
                        objectName,
                        objectType === 'procedure' ? 'PROCEDURE' : 'FUNCTION'
                    ]
                );

                return rows[0]?.routine_definition ?? null;
            }
        );
    }
}