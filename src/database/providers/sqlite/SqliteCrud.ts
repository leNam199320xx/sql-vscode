import type {
    DatabaseColumnInfo,
    QualifiedObjectName
} from '../contracts/providerTypes';
import { DatabaseError } from '../contracts/providerTypes';
import type { ICrudProvider, CrudOptions, CrudResult } from '../contracts/ICrudProvider';
import { toDatabaseError } from '../common/errors';
import type { SqliteConnection } from './SqliteConnection';
import type { SqliteMetadata } from './SqliteMetadata';
import { SqliteDialect } from './SqliteDialect';
import { bindSqliteValue } from './sqliteBinding';

type Row = Record<string, unknown>;

export class SqliteCrud implements ICrudProvider {
    private readonly dialect = new SqliteDialect();

    constructor(
        private readonly config: { database: string },
        private readonly connection: SqliteConnection,
        private readonly metadata: SqliteMetadata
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

    private qualify(table: QualifiedObjectName): string {
        if (
            table.database &&
            table.database !== 'main' &&
            table.database !== this.config.database
        ) {
            throw new DatabaseError(
                `Cross-database CRUD on "${table.database}" is not supported.`,
                'NOT_SUPPORTED',
                { provider: 'sqlite' }
            );
        }

        return table.schema && table.schema !== 'main'
            ? this.dialect.quoteQualifiedName([table.schema, table.name])
            : this.dialect.quoteIdentifier(table.name);
    }

    private validateData(
        data: Record<string, unknown>,
        columns: DatabaseColumnInfo[],
        operation: string
    ): void {
        const allowed = new Set(
            columns.map(column => column.name.toLowerCase())
        );

        for (const key of Object.keys(data)) {
            if (!allowed.has(key.toLowerCase())) {
                throw new DatabaseError(
                    `${operation}: unknown column "${key}".`,
                    'QUERY_FAILED',
                    { provider: 'sqlite' }
                );
            }
        }

        if (operation === 'UPDATE' && Object.keys(data).length === 0) {
            throw new DatabaseError(
                'UPDATE requires at least one column to change.',
                'INVALID_ARGUMENT',
                { provider: 'sqlite' }
            );
        }
    }

    private generatedColumns(columns: DatabaseColumnInfo[]): Set<string> {
        return new Set(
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
    }

    private buildCondition(
        columns: string[],
        values: unknown[]
    ): { clause: string; params: unknown[] } {
        const params: unknown[] = [];
        const conditions = columns.map((column, index) => {
            const value = values[index];
            const identifier = this.dialect.quoteIdentifier(column);

            if (value === null) {
                return `${identifier} IS NULL`;
            }

            const placeholder = this.dialect.parameterPlaceholder(params.length);
            params.push(value);
            return `${identifier} = ${placeholder}`;
        });

        return {
            clause: conditions.join(' AND '),
            params
        };
    }

    private findRowidColumn(
        table: QualifiedObjectName,
        columns: DatabaseColumnInfo[]
    ): string | null {
        const columnNames = new Set(
            columns.map(column => column.name.toLowerCase())
        );
        const qualified = this.qualify(table);

        // SQLite exposes the hidden row identifier through any unshadowed alias.
        for (const alias of ['rowid', '_rowid_', 'oid']) {
            if (columnNames.has(alias)) {
                continue;
            }

            try {
                const identifier = this.dialect.quoteIdentifier(alias);
                this.connection
                    .getDatabase()
                    .prepare(`SELECT ${identifier} FROM ${qualified} LIMIT 1`)
                    .get();
                return alias;
            } catch {
                // Try the next hidden-rowid alias; WITHOUT ROWID tables expose none.
            }
        }

        return null;
    }

    private buildWhere(
        table: QualifiedObjectName,
        where: Record<string, unknown>,
        primaryKeyColumns: string[],
        columns: DatabaseColumnInfo[]
    ): { clause: string; params: unknown[] } {
        const allowed = new Set(
            columns.map(column => column.name.toLowerCase())
        );

        if (Object.values(where).some(value => value === undefined)) {
            throw new DatabaseError(
                'WHERE values must not be undefined.',
                'INVALID_ARGUMENT',
                { provider: 'sqlite' }
            );
        }

        for (const [column, value] of Object.entries(where)) {
            if (
                value !== null &&
                typeof value === 'object' &&
                !(value instanceof Date) &&
                !Buffer.isBuffer(value)
            ) {
                throw new DatabaseError(
                    `WHERE value for "${column}" must be a scalar, date, or buffer.`,
                    'INVALID_ARGUMENT',
                    { provider: 'sqlite' }
                );
            }
        }

        const seen = new Set<string>();
        for (const key of Object.keys(where)) {
            const normalized = key.toLowerCase();
            if (seen.has(normalized)) {
                throw new DatabaseError(
                    `Duplicate WHERE column "${key}".`,
                    'INVALID_ARGUMENT',
                    { provider: 'sqlite' }
                );
            }
            seen.add(normalized);

            if (!allowed.has(normalized)) {
                throw new DatabaseError(
                    `UPDATE/DELETE: unknown column "${key}".`,
                    'QUERY_FAILED',
                    { provider: 'sqlite' }
                );
            }
        }

        if (primaryKeyColumns.length > 0) {
            const missing = primaryKeyColumns.filter(
                primaryKey => !Object.keys(where).some(
                    key => key.toLowerCase() === primaryKey.toLowerCase()
                )
            );

            if (missing.length > 0) {
                throw new DatabaseError(
                    `UPDATE/DELETE requires all primary key columns in WHERE: ${missing.join(', ')}.`,
                    'NOT_SUPPORTED',
                    { provider: 'sqlite' }
                );
            }

            for (const primaryKey of primaryKeyColumns) {
                const entry = Object.entries(where).find(
                    ([column]) => column.toLowerCase() === primaryKey.toLowerCase()
                );
                if (!entry || entry[1] === null || entry[1] === undefined) {
                    throw new DatabaseError(
                        `Primary key "${primaryKey}" must have a non-null value in WHERE.`,
                        'INVALID_ARGUMENT',
                        { provider: 'sqlite' }
                    );
                }
            }

            const selected = Object.keys(where).map(key => {
                const column = columns.find(
                    item => item.name.toLowerCase() === key.toLowerCase()
                );

                if (!column) {
                    throw new DatabaseError(
                        `UPDATE/DELETE: unknown column "${key}".`,
                        'QUERY_FAILED',
                        { provider: 'sqlite' }
                    );
                }

                return { column: column.name, value: where[key] };
            });

            return this.buildCondition(
                selected.map(entry => entry.column),
                selected.map(entry => entry.value)
            );
        }

        const rowidColumn = this.findRowidColumn(table, columns);
        if (!rowidColumn) {
            throw new DatabaseError(
                `Table "${table.name}" has no primary key and no accessible rowid; update/delete requires a primary key.`,
                'NOT_SUPPORTED',
                { provider: 'sqlite' }
            );
        }

        for (const key of Object.keys(where)) {
            if (!allowed.has(key.toLowerCase())) {
                throw new DatabaseError(
                    `UPDATE/DELETE: unknown column "${key}".`,
                    'QUERY_FAILED',
                    { provider: 'sqlite' }
                );
            }
        }

        const keys = Object.keys(where);
        if (keys.length === 0) {
            throw new DatabaseError(
                'UPDATE/DELETE requires a non-empty WHERE clause.',
                'INVALID_ARGUMENT',
                { provider: 'sqlite' }
            );
        }
        if (keys.some(key => where[key] === undefined)) {
            throw new DatabaseError(
                'WHERE values must not be undefined.',
                'INVALID_ARGUMENT',
                { provider: 'sqlite' }
            );
        }

        const direct = this.buildCondition(
            keys,
            keys.map(key => where[key])
        );
        const qualified = this.qualify(table);

        const rowid = this.dialect.quoteIdentifier(rowidColumn);

        return {
            clause: `${rowid} IN (SELECT ${rowid} FROM ${qualified} WHERE ${direct.clause} LIMIT 1)`,
            params: direct.params
        };
    }

    private returningClause(
        options: CrudOptions | undefined,
        columns: DatabaseColumnInfo[]
    ): string {
        const requested = options?.returningColumns;

        const columnsToReturn: string[] = (requested && requested.length > 0)
            ? requested
            : columns.map(column => column.name);

        const allowed = new Set(
            columns.map(column => column.name.toLowerCase())
        );

        for (const column of columnsToReturn) {
            if (!allowed.has(column.toLowerCase())) {
                throw new DatabaseError(
                    `RETURNING column not found: ${column}.`,
                    'QUERY_FAILED',
                    { provider: 'sqlite' }
                );
            }
        }

        return this.dialect.buildReturning(columnsToReturn);
    }

    private async execute(
        sql: string,
        params: unknown[],
        returning: boolean,
        executor?: CrudOptions['executor']
    ): Promise<{ rowsAffected: number; rows?: Row[] }> {
        if (executor) {
            return executor.execute(sql, params);
        }

        const statement = this.connection.getDatabase().prepare(sql);
        if (returning) {
            const rows = statement.all(...params) as Row[];
            return { rowsAffected: rows.length, rows };
        }

        const result = statement.run(...params);
        return { rowsAffected: result.changes };
    }

    async insert(
        table: QualifiedObjectName,
        data: Record<string, unknown>,
        options?: CrudOptions
    ): Promise<CrudResult> {
        try {
            const columns = await this.getColumns(table);
            const generated = this.generatedColumns(columns);
            const entries = Object.entries(data)
                .filter(([key, value]) =>
                    value !== undefined && !generated.has(key.toLowerCase())
                );

            this.validateData(data, columns, 'INSERT');

            const qualified = this.qualify(table);
            const returning = this.returningClause(options, columns);
            const columnList = entries
                .map(([column]) => this.dialect.quoteIdentifier(column));
            const placeholders = entries.map(
                (_, index) => this.dialect.parameterPlaceholder(index)
            );

            const sql = entries.length === 0
                ? `INSERT INTO ${qualified} DEFAULT VALUES${returning}`
                : `INSERT INTO ${qualified} (${columnList.join(', ')}) VALUES (${placeholders.join(', ')})${returning}`;

            const result = await this.execute(
                sql,
                entries.map(([, value]) => bindSqliteValue(value)),
                Boolean(returning),
                options?.executor
            );

            return result;
        } catch (error) {
            throw toDatabaseError(error, 'INSERT', 'QUERY_FAILED', 'sqlite');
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
            const generated = this.generatedColumns(columns);
            const updateData = Object.fromEntries(
                Object.entries(data).filter(([, value]) => value !== undefined)
            );

            for (const key of Object.keys(updateData)) {
                if (generated.has(key.toLowerCase())) {
                    throw new DatabaseError(
                        `Cannot update generated column "${key}".`,
                        'NOT_SUPPORTED',
                        { provider: 'sqlite' }
                    );
                }
            }

            this.validateData(updateData, columns, 'UPDATE');

            const whereClause = this.buildWhere(
                table,
                where,
                primaryKeyColumns,
                columns
            );
            const qualified = this.qualify(table);
            const returning = this.returningClause(options, columns);
            const sets = Object.entries(updateData).map(
                ([column], index) =>
                    `${this.dialect.quoteIdentifier(column)} = ${this.dialect.parameterPlaceholder(index)}`
            );

            const sql = `UPDATE ${qualified} SET ${sets.join(', ')} WHERE ${whereClause.clause}${returning}`;

            const result = await this.execute(
                sql,
                [
                    ...Object.values(updateData).map(bindSqliteValue),
                    ...whereClause.params.map(bindSqliteValue)
                ],
                Boolean(returning),
                options?.executor
            );

            return result;
        } catch (error) {
            throw toDatabaseError(error, 'UPDATE', 'QUERY_FAILED', 'sqlite');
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
            const whereClause = this.buildWhere(
                table,
                where,
                primaryKeyColumns,
                columns
            );
            const qualified = this.qualify(table);
            const returning = this.returningClause(options, columns);
            const sql = `DELETE FROM ${qualified} WHERE ${whereClause.clause}${returning}`;

            const result = await this.execute(
                sql,
                whereClause.params.map(bindSqliteValue),
                Boolean(returning),
                options?.executor
            );

            return result;
        } catch (error) {
            throw toDatabaseError(error, 'DELETE', 'QUERY_FAILED', 'sqlite');
        }
    }
}