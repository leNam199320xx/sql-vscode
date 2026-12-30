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
import type { SQLiteConnectionConfig } from '../contracts/providerTypes';
import { toDatabaseError } from '../common/errors';
import type { SqliteConnection } from './SqliteConnection';

interface PragmaColumn {
    cid: number;
    name: string;
    type: string;
    notnull: number;
    dflt_value: string | null;
    pk: number;
    hidden: number;
}

interface PragmaForeignKey {
    id: number;
    seq: number;
    table: string;
    from: string;
    to: string | null;
}

interface PragmaIndex {
    name: string | null;
    unique: number;
    origin: string;
    partial: number;
}

interface PragmaIndexColumn {
    seqno: number;
    name: string | null;
}

function parseSqliteType(type: string): {
    maxLength: number | null;
    precision: number | null;
    scale: number | null;
} {
    const match = /^\s*([A-Za-z][A-Za-z ]*?)(?:\s*\(\s*(\d+)\s*(?:,\s*(\d+)\s*)?\))?\s*$/i.exec(type);

    if (!match) {
        return { maxLength: null, precision: null, scale: null };
    }

    const base = match[1].trim().toUpperCase();
    const length = match[2] ? Number(match[2]) : null;
    const scale = match[3] ? Number(match[3]) : null;
    const hasLength = /CHAR|CLOB|TEXT|BINARY|BLOB/.test(base);

    return {
        maxLength: hasLength ? length : null,
        precision: hasLength ? null : length,
        scale
    };
}

function isGeneratedColumn(hidden: number): boolean {
    return hidden === 2 || hidden === 3;
}

export class SqliteMetadata implements IMetadataProvider {
    constructor(
        private readonly config: SQLiteConnectionConfig,
        private readonly connection: SqliteConnection
    ) {}

    private async run<T>(
        operation: string,
        action: () => T
    ): Promise<T> {
        try {
            return action();
        } catch (error) {
            throw toDatabaseError(error, operation, 'QUERY_FAILED', 'sqlite');
        }
    }

    async getDatabases(): Promise<string[]> {
        return this.run(
            'Lấy danh sách database',
            async () => [this.config.database]
        );
    }

    async getSchemas(database?: string): Promise<string[]> {
        return this.run(
            'Lấy danh sách schema',
            async () => ['main']
        );
    }

    async getTables(database?: string, schema?: string): Promise<DatabaseTableInfo[]> {
        if (schema !== undefined && schema !== 'main') {
            return [];
        }

        return this.run(
            'Lấy danh sách bảng',
            async () => {
                const rows = this.connection
                    .getDatabase()
                    .prepare(
                        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
                    )
                    .all() as Array<{ name: string }>;

                return rows.map(row => ({
                    name: row.name,
                    schema: 'main',
                    type: 'table' as const
                }));
            }
        );
    }

    async getViews(database?: string, schema?: string): Promise<DatabaseViewInfo[]> {
        if (schema !== undefined && schema !== 'main') {
            return [];
        }

        return this.run(
            'Lấy danh sách view',
            async () => {
                const rows = this.connection
                    .getDatabase()
                    .prepare(
                        "SELECT name FROM sqlite_master WHERE type = 'view' AND name NOT LIKE 'sqlite_%' ORDER BY name"
                    )
                    .all() as Array<{ name: string }>;

                return rows.map(row => ({
                    name: row.name,
                    schema: 'main',
                    type: 'view' as const
                }));
            }
        );
    }

    async getColumns(
        tableName: string,
        schema?: string
    ): Promise<DatabaseColumnInfo[]> {
        if (schema !== undefined && schema !== 'main') {
            return [];
        }

        return this.run(
            `Lấy metadata cột của ${tableName}`,
            () => {
                const rows = this.connection
                    .getDatabase()
                    .prepare('SELECT * FROM pragma_table_xinfo(?)')
                    .all(tableName) as PragmaColumn[];

                return rows.map(row => {
                    const parsed = parseSqliteType(row.type);

                    return {
                        name: row.name,
                        dataType: row.type,
                        isNullable: row.notnull === 0,
                        isPrimaryKey: row.pk > 0,
                        ordinalPosition: row.cid,
                        isIdentity: false,
                        isComputed: isGeneratedColumn(row.hidden),
                        isRowVersion: false,
                        hasDefault: row.dflt_value !== null,
                        defaultValue: row.dflt_value !== null
                            ? String(row.dflt_value)
                            : null,
                        maxLength: parsed.maxLength,
                        precision: parsed.precision,
                        scale: parsed.scale,
                        isGenerated: isGeneratedColumn(row.hidden)
                    };
                });
            }
        );
    }

    async getPrimaryKeys(
        tableName: string,
        schema?: string
    ): Promise<DatabasePrimaryKey[]> {
        if (schema !== undefined && schema !== 'main') {
            return [];
        }

        return this.run(
            `Lấy primary key của ${tableName}`,
            () => {
                const db = this.connection.getDatabase();
                const rows = db
                    .prepare('SELECT name, pk FROM pragma_table_info(?)')
                    .all(tableName) as Array<{ name: string; pk: number }>;
                const primary = rows
                    .filter(row => row.pk > 0)
                    .sort((a, b) => a.pk - b.pk);

                if (primary.length === 0) {
                    return [];
                }

                const index = db.prepare(
                    "SELECT name FROM pragma_index_list(?) WHERE origin = 'pk' LIMIT 1"
                ).get(tableName) as { name: string } | undefined;

                return [{
                    name: index?.name ?? 'PRIMARY KEY',
                    columns: primary.map(row => row.name)
                }];
            }
        );
    }

    async getForeignKeys(
        tableName: string,
        schema?: string
    ): Promise<DatabaseForeignKey[]> {
        if (schema !== undefined && schema !== 'main') {
            return [];
        }

        return this.run(
            `Lấy foreign key của ${tableName}`,
            () => {
                const db = this.connection.getDatabase();
                const rows = db
                    .prepare('SELECT * FROM pragma_foreign_key_list(?)')
                    .all(tableName) as PragmaForeignKey[];

                const groups = new Map<number, {
                    name: string;
                    columns: string[];
                    referencedTable: string;
                    referencedColumns: string[];
                }>();

                for (const row of rows.sort((a, b) => a.id - b.id || a.seq - b.seq)) {
                    let group = groups.get(row.id);

                    if (!group) {
                        group = {
                            name: `fk_${tableName}_${row.id}`,
                            columns: [],
                            referencedTable: row.table,
                            referencedColumns: []
                        };
                        groups.set(row.id, group);
                    }

                    group.columns.push(row.from);
                    group.referencedColumns.push(row.to ?? '');
                }

                return Array.from(groups.values()).map(group => {
                    const primaryKeys = group.referencedColumns.includes('')
                        ? (db.prepare(
                            'SELECT name FROM pragma_table_info(?) WHERE pk > 0 ORDER BY pk'
                        ).all(group.referencedTable) as Array<{ name: string }>)
                            .map(column => column.name)
                        : [];

                    return {
                        name: group.name,
                        columns: group.columns,
                        referencedSchema: 'main',
                        referencedTable: group.referencedTable,
                        referencedColumns: group.referencedColumns.map(
                            (column, index) => column || primaryKeys[index] || ''
                        )
                    };
                });
            }
        );
    }

    async getIndexes(
        tableName: string,
        schema?: string
    ): Promise<DatabaseIndexInfo[]> {
        if (schema !== undefined && schema !== 'main') {
            return [];
        }

        return this.run(
            `Lấy index của ${tableName}`,
            () => {
                const indexes = this.connection
                    .getDatabase()
                    .prepare('SELECT * FROM pragma_index_list(?)')
                    .all(tableName) as PragmaIndex[];

                const result: DatabaseIndexInfo[] = [];

                for (const index of indexes) {
                    if (!index.name) {
                        continue;
                    }

                    const columns = this.connection
                        .getDatabase()
                        .prepare('SELECT * FROM pragma_index_info(?)')
                        .all(index.name) as PragmaIndexColumn[];

                    result.push({
                        name: index.name,
                        columns: columns
                            .sort((a, b) => a.seqno - b.seqno)
                            .map(column => column.name ?? '(expression)'),
                        isUnique: Boolean(index.unique),
                        isPrimary: index.origin === 'pk',
                        isPartial: Boolean(index.partial)
                    });
                }

                return result;
            }
        );
    }

    async getStoredProcedures(
        database?: string,
        schema?: string
    ): Promise<DatabaseRoutineInfo[]> {
        return [];
    }

    async getFunctions(
        database?: string,
        schema?: string
    ): Promise<DatabaseRoutineInfo[]> {
        return [];
    }

    async getObjectDefinition(
        objectType: 'table' | 'view' | 'procedure' | 'function',
        name: string,
        schema?: string
    ): Promise<string | null> {
        if (objectType === 'procedure' || objectType === 'function') {
            return null;
        }

        if (schema !== undefined && schema !== 'main') {
            return null;
        }

        return this.run(
            `Lấy định nghĩa ${objectType} ${name}`,
            () => {
                const row = this.connection
                    .getDatabase()
                    .prepare(
                        'SELECT sql FROM sqlite_master WHERE type = ? AND name = ?'
                    )
                    .get(
                        objectType === 'table' ? 'table' : 'view',
                        name
                    ) as { sql: string | null } | undefined;

                return row?.sql ?? null;
            }
        );
    }
}