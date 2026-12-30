import type {
    DatabaseColumnInfo,
    DatabasePrimaryKey,
    QualifiedObjectName
} from '../contracts/providerTypes';
import { DatabaseError } from '../contracts/providerTypes';
import type { ICrudProvider, CrudOptions, CrudResult } from '../contracts/ICrudProvider';
import { toDatabaseError } from '../common/errors';
import type { MySqlConnection } from './MySqlConnection';
import type { MySqlMetadata } from './MySqlMetadata';
import { MySqlDialect } from './MySqlDialect';

type Row = Record<string, unknown>;

export class MySqlCrud implements ICrudProvider {
    private readonly dialect = new MySqlDialect();

    constructor(
        private readonly config: { database: string },
        private readonly connection: MySqlConnection,
        private readonly metadata: MySqlMetadata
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
                { provider: 'mysql' }
            );
        }

        const schema = table.schema ?? table.database ?? this.config.database;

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
                    { provider: 'mysql' }
                );
            }

            if (Object.prototype.hasOwnProperty.call(result, column)) {
                throw new DatabaseError(
                    `Duplicate column "${column}".`,
                    'QUERY_FAILED',
                    { provider: 'mysql' }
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
                    { provider: 'mysql' }
                );
            }
        }

        return data;
    }

    private buildWhere(
        where: Row,
        columns: DatabaseColumnInfo[],
        primaryKeyColumns: string[]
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
                    { provider: 'mysql' }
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
                        { provider: 'mysql' }
                    );
                }
            }
        } else if (Object.keys(resolved).length === 0) {
            throw new DatabaseError(
                'UPDATE/DELETE requires a non-empty WHERE clause when the table has no primary key.',
                'NOT_SUPPORTED',
                { provider: 'mysql' }
            );
        }

        const clauses: string[] = [];
        const params: unknown[] = [];

        for (const [column, value] of Object.entries(resolved)) {
            if (value === undefined) {
                throw new DatabaseError(
                    `WHERE value for "${column}" must not be undefined.`,
                    'QUERY_FAILED',
                    { provider: 'mysql' }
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
                    { provider: 'mysql' }
                );
            }

            clauses.push(
                `${this.dialect.quoteIdentifier(column)} = ${this.dialect.parameterPlaceholder(params.length)}`
            );
            params.push(value);
        }

        return { clause: clauses.join(' AND '), params };
    }
    private async execute(
        sql: string,
        values: unknown[],
        executor?: CrudOptions['executor']
    ): Promise<{ rowsAffected: number }> {
        if (executor) { return executor.execute(sql, values); }

        try {
            const [result] = await this.connection.getPool().execute(
                { sql, timeout: this.connection.requestTimeout }, values as any[]
            );

            return {
                rowsAffected: 'affectedRows' in result
                    ? Number(result.affectedRows) : 0
            };
        } catch (error) {
            throw toDatabaseError(error, 'Execute query', 'QUERY_FAILED', 'mysql');
        }
    }

    async insert(
        table: QualifiedObjectName,
        data: Record<string, unknown>,
        options?: CrudOptions
    ): Promise<CrudResult> {
        try {
            if (options?.returningColumns && options.returningColumns.length > 0) {
                throw new DatabaseError(
                    'MySQL INSERT ... RETURNING is not supported by this provider.',
                    'NOT_SUPPORTED',
                    { provider: 'mysql' }
                );
            }

            const columns = await this.getColumns(table);
            const resolved = this.resolveData(data, columns);
            const filtered = this.filterGenerated(resolved, columns);
            const { qualified } = this.resolveTable(table);
            const columnNames = Object.keys(filtered);

            if (columnNames.length === 0) {
                const result = await this.execute(
                    `INSERT INTO ${qualified} () VALUES ()`,
                    [],
                    options?.executor
                );

                return { rowsAffected: result.rowsAffected };
            }

            const placeholders = columnNames.map(
                (_, index) => this.dialect.parameterPlaceholder(index)
            );
            const sql = `INSERT INTO ${qualified} (${columnNames
                .map(column => this.dialect.quoteIdentifier(column))
                .join(', ')}) VALUES (${placeholders.join(', ')})`;

            const result = await this.execute(sql, Object.values(filtered), options?.executor);
            return { rowsAffected: result.rowsAffected };
        } catch (error) {
            throw toDatabaseError(error, 'INSERT', 'QUERY_FAILED', 'mysql');
        }
    }

    async update(
        table: QualifiedObjectName,
        data: Record<string, unknown>,
        where: Record<string, unknown>,
        options?: CrudOptions
    ): Promise<CrudResult> {
        try {
            if (options?.returningColumns && options.returningColumns.length > 0) {
                throw new DatabaseError(
                    'MySQL UPDATE ... RETURNING is not supported by this provider.',
                    'NOT_SUPPORTED',
                    { provider: 'mysql' }
                );
            }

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
                primaryKeyColumns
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
            const rowLimit = primaryKeyColumns.length === 0 ? ' LIMIT 1' : '';
            const sql = `UPDATE ${qualified} SET ${sets.join(', ')} WHERE ${clause}${rowLimit}`;

            const result = await this.execute(sql, [
                ...Object.values(setValues),
                ...params
            ], options?.executor);

            return { rowsAffected: result.rowsAffected };
        } catch (error) {
            throw toDatabaseError(error, 'UPDATE', 'QUERY_FAILED', 'mysql');
        }
    }

    async delete(
        table: QualifiedObjectName,
        where: Record<string, unknown>,
        options?: CrudOptions
    ): Promise<CrudResult> {
        try {
            if (options?.returningColumns && options.returningColumns.length > 0) {
                throw new DatabaseError(
                    'MySQL DELETE ... RETURNING is not supported by this provider.',
                    'NOT_SUPPORTED',
                    { provider: 'mysql' }
                );
            }

            const columns = await this.getColumns(table);
            const primaryKeyColumns = await this.getPrimaryKeys(table);
            const { clause, params } = this.buildWhere(
                where,
                columns,
                primaryKeyColumns
            );
            const { qualified } = this.resolveTable(table);
            const result = await this.execute(
                `DELETE FROM ${qualified} WHERE ${clause}${primaryKeyColumns.length === 0 ? ' LIMIT 1' : ''}`,
                params,
                options?.executor
            );

            return { rowsAffected: result.rowsAffected };
        } catch (error) {
            throw toDatabaseError(error, 'DELETE', 'QUERY_FAILED', 'mysql');
        }
    }
}