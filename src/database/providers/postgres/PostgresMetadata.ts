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
import type { PostgresConnectionConfig } from '../contracts/providerTypes';
import { toDatabaseError } from '../common/errors';
import type { PostgresConnection } from './PostgresConnection';

interface ColumnRow {
    column_name: string;
    data_type: string;
    is_nullable: string;
    column_default: string | null;
    ordinal_position: number;
    character_maximum_length: number | null;
    numeric_precision: number | null;
    numeric_scale: number | null;
    is_identity: string;
    is_generated: string;
}

interface ForeignKeyRow {
    constraint_name: string;
    column_name: string;
    referenced_column: string;
    referenced_schema: string;
    referenced_table: string;
    ordinal_position: number;
}

interface IndexRow {
    index_name: string;
    columns: string[] | string;
    is_unique: boolean;
    is_primary: boolean;
    is_partial: boolean;
}

interface RoutineRow {
    routine_name: string;
    specific_schema: string;
    routine_type: string;
    routine_definition: string | null;
}

interface TableRow {
    name: string;
    type: string;
}

export class PostgresMetadata implements IMetadataProvider {
    constructor(
        private readonly config: PostgresConnectionConfig,
        private readonly connection: PostgresConnection
    ) {}

    private async run<T>(
        operation: string,
        action: () => Promise<T>
    ): Promise<T> {
        try {
            return await action();
        } catch (error) {
            throw toDatabaseError(error, operation, 'QUERY_FAILED', 'postgres');
        }
    }

    private resolve(
        tableName: string,
        schema?: string
    ): { schema: string; name: string } {
        const parts = tableName.trim().split('.');

        if (parts.length === 1) {
            return {
                schema: schema ?? 'public',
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
            if (parts[0] !== this.config.database) {
                throw new Error(
                    `Cross-database metadata access on "${parts[0]}" is not supported.`
                );
            }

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
        const result = await this.connection.getClient().query({
            text: sql,
            values
        });

        return result.rows as T[];
    }

    async getDatabases(): Promise<string[]> {
        return this.run(
            'List databases',
            async () => {
                const rows = await this.query<{ datname: string }>(
                    `SELECT datname
                     FROM pg_database
                     WHERE datistemplate = false
                       AND datname <> 'template0'
                     ORDER BY datname`,
                    []
                );

                return rows.map(row => row.datname);
            }
        );
    }

    async getSchemas(database?: string): Promise<string[]> {
        if (database !== undefined && database !== this.config.database) {
            throw new Error(
                `Cross-database metadata access on "${database}" is not supported.`
            );
        }

        return this.run(
            'List schemas',
            async () => {
                const rows = await this.query<{ nspname: string }>(
                    `SELECT nspname
                     FROM pg_namespace
                     WHERE nspname NOT LIKE 'pg\_%'
                       AND nspname <> 'information_schema'
                     ORDER BY nspname`,
                    []
                );

                return rows.map(row => row.nspname);
            }
        );
    }

    async getTables(database?: string, schema?: string): Promise<DatabaseTableInfo[]> {
        this.assertSameDatabase(database);
        const effectiveSchema = schema ?? 'public';

        return this.run(
            'List tables',
            async () => {
                const rows = await this.query<TableRow>(
                    `SELECT table_name AS name, table_type AS type
                     FROM information_schema.tables
                     WHERE table_schema = $1
                       AND table_type = 'BASE TABLE'
                     ORDER BY table_name`,
                    [effectiveSchema]
                );

                return rows.map(row => ({
                    name: row.name,
                    schema: effectiveSchema,
                    type: row.type === 'VIEW'
                        ? 'view' as const
                        : 'table' as const
                }));
            }
        );
    }

    async getViews(database?: string, schema?: string): Promise<DatabaseViewInfo[]> {
        this.assertSameDatabase(database);
        const effectiveSchema = schema ?? 'public';

        return this.run(
            'List views',
            async () => {
                const rows = await this.query<TableRow>(
                    `SELECT table_name AS name, table_type AS type
                     FROM information_schema.tables
                     WHERE table_schema = $1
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
                                is_nullable,
                                column_default,
                                ordinal_position,
                                character_maximum_length,
                                numeric_precision,
                                numeric_scale,
                                is_identity,
                                is_generated
                         FROM information_schema.columns
                         WHERE table_schema = $1
                           AND table_name = $2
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

                return rows.map(row => ({
                    name: row.column_name,
                    dataType: row.data_type,
                    isNullable: row.is_nullable === 'YES',
                    isPrimaryKey: primaryKeyColumns.has(
                        row.column_name.toLowerCase()
                    ),
                    ordinalPosition: row.ordinal_position,
                    isIdentity: row.is_identity === 'YES',
                    isComputed: row.is_generated !== 'NEVER',
                    isRowVersion: false,
                    hasDefault: row.column_default !== null,
                    defaultValue: row.column_default,
                    maxLength: row.character_maximum_length,
                    precision: row.numeric_precision,
                    scale: row.numeric_scale,
                    isGenerated:
                        row.is_identity === 'YES' ||
                        row.is_generated !== 'NEVER'
                }));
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
                       AND tc.table_schema = $1
                       AND tc.table_name = $2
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
                    `SELECT con.conname AS constraint_name,
                            source_column.attname AS column_name,
                            referenced_column.attname AS referenced_column,
                            referenced_schema.nspname AS referenced_schema,
                            referenced_table.relname AS referenced_table,
                            key_columns.ordinality AS ordinal_position
                     FROM pg_constraint con
                     JOIN pg_class source_table ON source_table.oid = con.conrelid
                     JOIN pg_namespace source_schema ON source_schema.oid = source_table.relnamespace
                     JOIN pg_class referenced_table ON referenced_table.oid = con.confrelid
                     JOIN pg_namespace referenced_schema ON referenced_schema.oid = referenced_table.relnamespace
                     CROSS JOIN LATERAL unnest(con.conkey, con.confkey)
                         WITH ORDINALITY AS key_columns(source_attnum, referenced_attnum, ordinality)
                     JOIN pg_attribute source_column
                       ON source_column.attrelid = source_table.oid
                      AND source_column.attnum = key_columns.source_attnum
                     JOIN pg_attribute referenced_column
                       ON referenced_column.attrelid = referenced_table.oid
                      AND referenced_column.attnum = key_columns.referenced_attnum
                     WHERE con.contype = 'f'
                       AND source_schema.nspname = $1
                       AND source_table.relname = $2
                     ORDER BY con.conname, key_columns.ordinality`,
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
                            referencedSchema: row.referenced_schema,
                            referencedTable: row.referenced_table,
                            referencedColumns: []
                        };
                        grouped.set(row.constraint_name, foreignKey);
                    }

                    foreignKey.columns.push(row.column_name);
                    foreignKey.referencedColumns.push(row.referenced_column);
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
                    `SELECT i.relname AS index_name,
                            array_agg(COALESCE(a.attname, '(expression)') ORDER BY k.ord) AS columns,
                            ix.indisunique AS is_unique,
                            ix.indisprimary AS is_primary,
                            ix.indpred IS NOT NULL AS is_partial
                     FROM pg_index ix
                     JOIN pg_class i ON i.oid = ix.indexrelid
                     JOIN pg_class t ON t.oid = ix.indrelid
                     JOIN pg_namespace n ON n.oid = t.relnamespace
                     CROSS JOIN LATERAL unnest(ix.indkey) WITH ORDINALITY AS k(attnum, ord)
                     LEFT JOIN pg_attribute a
                       ON a.attrelid = t.oid
                      AND a.attnum = k.attnum
                     WHERE n.nspname = $1
                       AND t.relname = $2
                       AND k.ord <= ix.indnkeyatts
                     GROUP BY i.relname, ix.indisunique, ix.indisprimary, ix.indpred
                     ORDER BY i.relname`,
                    [tableSchema, name]
                );

                return rows.map(row => ({
                    name: row.index_name,
                    columns: Array.isArray(row.columns)
                        ? row.columns
                        : String(row.columns)
                                .replace(/^\{/, '')
                                .replace(/\}$/, '')
                                .split(',')
                                .filter(column => column.length > 0),
                    isUnique: row.is_unique,
                    isPrimary: row.is_primary,
                    isPartial: row.is_partial
                }));
            }
        );
    }

    async getStoredProcedures(
        database?: string,
        schema?: string
    ): Promise<DatabaseRoutineInfo[]> {
        this.assertSameDatabase(database);
        const effectiveSchema = schema ?? 'public';

        return this.run(
            'List stored procedures',
            async () => {
                const rows = await this.query<RoutineRow>(
                    `SELECT routine_name,
                            specific_schema,
                            routine_type,
                            routine_definition
                     FROM information_schema.routines
                     WHERE specific_schema = $1
                       AND routine_type = 'PROCEDURE'
                     ORDER BY routine_name`,
                    [effectiveSchema]
                );

                return rows.map(row => ({
                    name: row.routine_name,
                    schema: row.specific_schema,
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
        this.assertSameDatabase(database);
        const effectiveSchema = schema ?? 'public';

        return this.run(
            'List functions',
            async () => {
                const rows = await this.query<RoutineRow>(
                    `SELECT routine_name,
                            specific_schema,
                            routine_type,
                            routine_definition
                     FROM information_schema.routines
                     WHERE specific_schema = $1
                       AND routine_type = 'FUNCTION'
                     ORDER BY routine_name`,
                    [effectiveSchema]
                );

                return rows.map(row => ({
                    name: row.routine_name,
                    schema: row.specific_schema,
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
                    const rows = await this.query<{ definition: string | null }>(
                        `SELECT pg_get_viewdef(c.oid, true) AS definition
                         FROM pg_class c
                         JOIN pg_namespace n ON n.oid = c.relnamespace
                         WHERE n.nspname = $1
                           AND c.relname = $2
                           AND c.relkind = 'v'`,
                        [objectSchema, objectName]
                    );

                    return rows[0]?.definition ?? null;
                }

                const rows = await this.query<RoutineRow>(
                    `SELECT routine_definition
                     FROM information_schema.routines
                     WHERE specific_schema = $1
                       AND routine_name = $2
                       AND routine_type = $3`,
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

    private assertSameDatabase(database?: string): void {
        if (database !== undefined && database !== this.config.database) {
            throw new Error(
                `Cross-database metadata access on "${database}" is not supported.`
            );
        }
    }
}