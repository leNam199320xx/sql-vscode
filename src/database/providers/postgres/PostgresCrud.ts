import type {
    DatabaseColumnInfo,
    QualifiedObjectName
} from '../contracts/providerTypes';
import { DatabaseError } from '../contracts/providerTypes';
import type { ICrudProvider, CrudOptions, CrudResult } from '../contracts/ICrudProvider';
import { toDatabaseError } from '../common/errors';
import type { PostgresConnection } from './PostgresConnection';
import type { PostgresMetadata } from './PostgresMetadata';
import { PostgresDialect } from './PostgresDialect';

type Row = Record<string, unknown>;

interface ExecutedQuery {
    rowsAffected: number;
    rows: Row[];
}

export class PostgresCrud implements ICrudProvider {
    private readonly dialect = new PostgresDialect();

    constructor(
        private readonly config: { database: string },
        private readonly connection: PostgresConnection,
        private readonly metadata: PostgresMetadata
    ) { }

    private async getColumns(
        table: QualifiedObjectName
    ): Promise<DatabaseColumnInfo[]> {
        return this.metadata.getColumns(table.name, table.schema);
    }

    private async getPrimaryKeys(
        table: QualifiedObjectName
    ): Promise<string[]> {
        const primaryKeys = await this.metadata.getPrimaryKeys(
            table.name,
            table.schema
        );

        return primaryKeys.flatMap(primaryKey => primaryKey.columns);
    }

    private resolveTable(table: QualifiedObjectName): {
        schema: string;
        name: string;
        qualified: string;
    } {
        if (table.database && table.database !== this.config.database) {
            throw new DatabaseError(
                `Cross-database CRUD on "${table.database}" is not supported.`,
                'NOT_SUPPORTED',
                { provider: 'postgres' }
            );
        }

        const schema = table.schema ?? table.database ?? 'public';

        return {
            schema,
            name: table.name,
            qualified: this.dialect.quoteQualifiedName([schema, table.name])
        };
    }

    private resolveData(
        data: Record<string, unknown>,
        columns: DatabaseColumnInfo[]
    ): Row {
        const byName = new Map(
            columns.map(column => [column.name.toLowerCase(), column.name])
        );
        const result: Row = {};

        for (const [key, value] of Object.entries(data)) {
            const column = byName.get(key.toLowerCase());

            if (!column) {
                throw new DatabaseError(
                    `Unknown column "${key}".`,
                    'QUERY_FAILED',
                    { provider: 'postgres' }
                );
            }

            if (Object.prototype.hasOwnProperty.call(result, column)) {
                throw new DatabaseError(
                    `Duplicate column "${column}".`,
                    'QUERY_FAILED',
                    { provider: 'postgres' }
                );
            }

            result[column] = value;
        }

        return result;
    }

    private resolveWhere(
        where: Record<string, unknown>,
        columns: DatabaseColumnInfo[]
    ): Row {
        return this.resolveData(where, columns);
    }

    private filterGenerated(
        data: Row,
        columns: DatabaseColumnInfo[]
    ): Row {
        const generated = new Set(
            columns
                .filter(column =>
                    Boolean(
                        column.isGenerated ||
                        column.isIdentity ||
                        column.isComputed ||
                        column.isRowVersion
                    )
                )
                .map(column => column.name.toLowerCase())
        );

        return Object.fromEntries(
            Object.entries(data).filter(([column, value]) =>
                value !== undefined && !generated.has(column.toLowerCase())
            )
        );
    }

    private buildSet(
        data: Row,
        columns: DatabaseColumnInfo[],
        primaryKeyColumns: string[]
    ): Row {
        const primaryKeys = new Set(
            primaryKeyColumns.map(column => column.toLowerCase())
        );
        const generated = new Set(
            columns
                .filter(column =>
                    Boolean(
                        column.isGenerated ||
                        column.isIdentity ||
                        column.isComputed ||
                        column.isRowVersion
                    )
                )
                .map(column => column.name.toLowerCase())
        );

        for (const column of Object.keys(data)) {
            const key = column.toLowerCase();

            if (primaryKeys.has(key) || generated.has(key)) {
                throw new DatabaseError(
                    `Cannot update primary key or generated column "${column}".`,
                    'NOT_SUPPORTED',
                    { provider: 'postgres' }
                );
            }
        }

        return data;
    }

    private buildWhere(
        where: Row,
        columns: DatabaseColumnInfo[],
        primaryKeyColumns: string[],
        parameterOffset = 0
    ): { clause: string; params: unknown[] } {
        const resolved = this.resolveWhere(where, columns);

        if (primaryKeyColumns.length > 0) {
            const missing = primaryKeyColumns.filter(
                column => !Object.keys(resolved).some(
                    key => key.toLowerCase() === column.toLowerCase()
                )
            );

            if (missing.length > 0) {
                throw new DatabaseError(
                    `UPDATE/DELETE requires all primary key columns in WHERE: ${missing.join(', ')}.`,
                    'NOT_SUPPORTED',
                    { provider: 'postgres' }
                );
            }

            for (const primaryKey of primaryKeyColumns) {
                const entry = Object.entries(resolved).find(
                    ([column]) => column.toLowerCase() === primaryKey.toLowerCase()
                );
                if (!entry || entry[1] === null || entry[1] === undefined) {
                    throw new DatabaseError(
                        `Primary key "${primaryKey}" must have a non-null value in WHERE.`,
                        'INVALID_ARGUMENT',
                        { provider: 'postgres' }
                    );
                }
            }
        } else if (Object.keys(resolved).length === 0) {
            throw new DatabaseError(
                'UPDATE/DELETE requires a non-empty WHERE clause when the table has no primary key.',
                'NOT_SUPPORTED',
                { provider: 'postgres' }
            );
        }

        const clauses: string[] = [];
        const params: unknown[] = [];

        for (const [column, value] of Object.entries(resolved)) {
            if (value === undefined) {
                throw new DatabaseError(
                    `WHERE value for "${column}" must not be undefined.`,
                    'QUERY_FAILED',
                    { provider: 'postgres' }
                );
            }

            if (value === null) {
                clauses.push(`${this.dialect.quoteIdentifier(column)} IS NULL`);
                continue;
            }

            if (
                typeof value === 'object' &&
                !(value instanceof Date) &&
                !Buffer.isBuffer(value)
            ) {
                throw new DatabaseError(
                    `Cannot compare object value for column "${column}".`,
                    'QUERY_FAILED',
                    { provider: 'postgres' }
                );
            }

            clauses.push(
                `${this.dialect.quoteIdentifier(column)} = ${this.dialect.parameterPlaceholder(parameterOffset + params.length)}`
            );
            params.push(value);
        }

        return { clause: clauses.join(' AND '), params };
    }
    private async execute(
        sql: string,
        values: unknown[],
        executor?: CrudOptions['executor']
    ): Promise<ExecutedQuery> {
        try {
            if (executor) {
                const result = await executor.execute(sql, values);
                return {
                    rowsAffected: result.rowsAffected,
                    rows: result.rows ?? []
                };
            }

            const result = await this.connection.getClient().query({
                text: sql,
                values
            });

            return {
                rowsAffected: result.rowCount ?? result.rows.length,
                rows: result.rows as Row[]
            };
        } catch (error) {
            throw toDatabaseError(
                error,
                'Execute query',
                'QUERY_FAILED',
                'postgres'
            );
        }
    }
    private returningClause(
        columns: DatabaseColumnInfo[],
        options?: CrudOptions
    ): string {
        const requested = options?.returningColumns;

        if (requested && requested.length > 0) {
            const byName = new Map(
                columns.map(column => [column.name.toLowerCase(), column.name])
            );

            return this.dialect.buildReturning(
                requested.map(column => {
                    const actual = byName.get(column.toLowerCase());

                    if (!actual) {
                        throw new DatabaseError(
                            `Unknown returning column "${column}".`,
                            'QUERY_FAILED',
                            { provider: 'postgres' }
                        );
                    }

                    return actual;
                })
            );
        }

        return this.dialect.buildReturning(
            columns.map(column => column.name)
        );
    }

    async insert(
        table: QualifiedObjectName,
        data: Record<string, unknown>,
        options?: CrudOptions
    ): Promise<CrudResult> {
        try {
            const columns = await this.getColumns(table);
            const resolved = this.resolveData(data, columns);
            const filtered = this.filterGenerated(resolved, columns);
            const { qualified } = this.resolveTable(table);
            const columnNames = Object.keys(filtered);
            const returning = this.returningClause(columns, options);
            const returningSql = returning.length > 0 ? ` ${returning}` : '';

            if (columnNames.length === 0) {
                const result = await this.execute(
                    `INSERT INTO ${qualified} DEFAULT VALUES${returningSql}`,
                    [], options?.executor
                );

                return {
                    rowsAffected: result.rowsAffected,
                    rows: result.rows
                };
            }

            const placeholders = columnNames.map(
                (_, index) => this.dialect.parameterPlaceholder(index)
            );
            const sql = `INSERT INTO ${qualified} (${columnNames
                .map(column => this.dialect.quoteIdentifier(column))
                .join(', ')}) VALUES (${placeholders.join(', ')})${returningSql}`;

            const result = await this.execute(sql, Object.values(filtered), options?.executor);

            return {
                rowsAffected: result.rowsAffected,
                rows: result.rows
            };
        } catch (error) {
            throw toDatabaseError(error, 'INSERT', 'QUERY_FAILED', 'postgres');
        }
    }

    async update(
        table: QualifiedObjectName,
        data: Record<string, unknown>,
        where: Record<string, unknown>,
        options?: CrudOptions
    ): Promise<CrudResult> {
        try {
            const columns = await this.getColumns(table);
            const primaryKeyColumns = await this.getPrimaryKeys(table);
            const resolved = this.resolveData(data, columns);
            const updateValues = Object.fromEntries(
                Object.entries(resolved).filter(([, value]) => value !== undefined)
            );
            const setValues = this.buildSet(updateValues, columns, primaryKeyColumns);
            const { clause, params } = this.buildWhere(
                where,
                columns,
                primaryKeyColumns,
                Object.keys(setValues).length
            );
            const { qualified } = this.resolveTable(table);
            const columnNames = Object.keys(setValues);

            if (columnNames.length === 0) {
                return { rowsAffected: 0 };
            }

            const sets = columnNames.map(
                (column, index) =>
                    `${this.dialect.quoteIdentifier(column)} = ${this.dialect.parameterPlaceholder(index)}`
            );
            const returning = this.returningClause(columns, options);
            const safeWhere = primaryKeyColumns.length === 0
                ? `(tableoid, ctid) IN (SELECT tableoid, ctid FROM ${qualified} WHERE ${clause} LIMIT 1)`
                : clause;
            const sql = `UPDATE ${qualified} SET ${sets.join(', ')} WHERE ${safeWhere}${returning ? ` ${returning}` : ''
                }`;

            const result = await this.execute(sql, [
                ...Object.values(setValues),
                ...params
            ], options?.executor);

            return {
                rowsAffected: result.rowsAffected,
                rows: result.rows
            };
        } catch (error) {
            throw toDatabaseError(error, 'UPDATE', 'QUERY_FAILED', 'postgres');
        }
    }

    async delete(
        table: QualifiedObjectName,
        where: Record<string, unknown>,
        options?: CrudOptions
    ): Promise<CrudResult> {
        try {
            const columns = await this.getColumns(table);
            const primaryKeyColumns = await this.getPrimaryKeys(table);
            const { clause, params } = this.buildWhere(
                where,
                columns,
                primaryKeyColumns
            );
            const { qualified } = this.resolveTable(table);
            const returning = this.returningClause(columns, options);
            const safeWhere = primaryKeyColumns.length === 0
                ? `(tableoid, ctid) IN (SELECT tableoid, ctid FROM ${qualified} WHERE ${clause} LIMIT 1)`
                : clause;
            const sql = `DELETE FROM ${qualified} WHERE ${safeWhere}${returning ? ` ${returning}` : ''
                }`;

            const result = await this.execute(sql, params, options?.executor);

            return {
                rowsAffected: result.rowsAffected,
                rows: result.rows
            };
        } catch (error) {
            throw toDatabaseError(error, 'DELETE', 'QUERY_FAILED', 'postgres');
        }
    }
}