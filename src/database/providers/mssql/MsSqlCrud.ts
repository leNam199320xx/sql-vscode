import type {
    DatabaseColumnInfo,
    DatabasePrimaryKey,
    QualifiedObjectName
} from '../contracts/providerTypes';
import {
    DatabaseError
} from '../contracts/providerTypes';
import type { ICrudProvider } from '../contracts/ICrudProvider';
import type { CrudOptions, CrudResult } from '../contracts/ICrudProvider';
import type { ColumnSchema, NamedSqlConfig } from '../../types';

import {
    deleteTableRow,
    insertTableRow,
    updateTableRow
} from '../../crudService';

import { MsSqlMetadata } from './MsSqlMetadata';
import { toDatabaseError } from '../common/errors';

type LegacyRow = Record<string, any>;

export class MsSqlCrud implements ICrudProvider {
    private readonly metadata: MsSqlMetadata;

    constructor(private readonly config: NamedSqlConfig) {
        this.metadata = new MsSqlMetadata(config);
    }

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

        return primaryKeys.flatMap(
            (primaryKey: DatabasePrimaryKey) => primaryKey.columns
        );
    }

    private quoteIdentifier(value: string): string {
        return `[${value.replace(/]/g, ']]')}]`;
    }

    private isDateTimeType(dataType: string): boolean {
        return ['date', 'datetime', 'datetime2', 'smalldatetime', 'datetimeoffset', 'time']
            .includes(dataType.toLowerCase());
    }

    private normalizeValue(value: unknown): unknown {
        if (
            typeof value === 'string' &&
            /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)
        ) {
            const date = new Date(value);
            if (Number.isNaN(date.getTime())) {
                throw new DatabaseError('Invalid date value.', 'INVALID_ARGUMENT', { provider: 'mssql' });
            }
            return date;
        }
        return value;
    }

    private quotedTable(table: QualifiedObjectName): string {
        this.qualify(table);
        return table.schema
            ? `${this.quoteIdentifier(table.schema)}.${this.quoteIdentifier(table.name)}`
            : this.quoteIdentifier(table.name);
    }

    private qualify(table: QualifiedObjectName): string {
        if (
            table.database &&
            this.config.database &&
            table.database !== this.config.database
        ) {
            throw new DatabaseError(
                `Cross-database CRUD on "${table.database}" is not supported.`,
                'NOT_SUPPORTED',
                { provider: 'mssql' }
            );
        }

        return table.schema
            ? `${table.schema}.${table.name}`
            : table.name;
    }

    private mapColumns(columns: DatabaseColumnInfo[]): ColumnSchema[] {
        return columns.map(column => ({
            columnName: column.name,
            dataType: column.dataType,
            isNullable: column.isNullable,
            isIdentity: column.isIdentity ?? false,
            isComputed: column.isComputed ?? false,
            hasDefault: column.hasDefault ?? false,
            isRowVersion: column.isRowVersion ?? false
        }));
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
                    { provider: 'mssql' }
                );
            }
        }
    }

    private filterGeneratedColumns(
        data: Record<string, unknown>,
        columns: DatabaseColumnInfo[]
    ): LegacyRow {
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

        const result: LegacyRow = {};

        for (const [key, value] of Object.entries(data)) {
            if (!generated.has(key.toLowerCase()) && value !== undefined) {
                result[key] = value;
            }
        }

        return result;
    }

    private async resolveWhere(
        where: Record<string, unknown>,
        primaryKeyColumns: string[],
        columns: DatabaseColumnInfo[]
    ): Promise<LegacyRow> {
        if (Object.keys(where).length === 0) {
            throw new DatabaseError(
                'UPDATE/DELETE requires a non-empty WHERE clause.',
                'INVALID_ARGUMENT',
                { provider: 'mssql' }
            );
        }

        const allowed = new Set(columns.map(column => column.name.toLowerCase()));
        const seen = new Set<string>();

        for (const [key, value] of Object.entries(where)) {
            const normalized = key.toLowerCase();
            if (seen.has(normalized)) {
                throw new DatabaseError(`Duplicate WHERE column "${key}".`, 'INVALID_ARGUMENT', { provider: 'mssql' });
            }
            seen.add(normalized);
            if (!allowed.has(normalized)) {
                throw new DatabaseError(`UPDATE/DELETE: unknown column "${key}".`, 'INVALID_ARGUMENT', { provider: 'mssql' });
            }
            if (value === undefined) {
                throw new DatabaseError(`WHERE value for "${key}" must not be undefined.`, 'INVALID_ARGUMENT', { provider: 'mssql' });
            }
            if (
                value !== null &&
                typeof value === 'object' &&
                !(value instanceof Date) &&
                !Buffer.isBuffer(value)
            ) {
                throw new DatabaseError(
                    `WHERE value for "${key}" must be a scalar, date, or buffer.`,
                    'INVALID_ARGUMENT',
                    { provider: 'mssql' }
                );
            }
        }

        if (primaryKeyColumns.length === 0) {
            return where as LegacyRow;
        }

        const missing = primaryKeyColumns.filter(
            primaryKey => !Object.keys(where).some(
                key => key.toLowerCase() === primaryKey.toLowerCase()
            )
        );

        if (missing.length > 0) {
            throw new DatabaseError(
                `UPDATE/DELETE requires all primary key columns in WHERE: ${missing.join(', ')}.`,
                'NOT_SUPPORTED',
                { provider: 'mssql' }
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
                    { provider: 'mssql' }
                );
            }
        }

        // Giữ cả các cột gốc đã được xác thực để phát hiện lost update.
        return where as LegacyRow;
    }

    private assertNoReturning(options?: CrudOptions): void {
        if (options?.returningColumns && options.returningColumns.length > 0) {
            throw new DatabaseError(
                'SQL Server INSERT/UPDATE/DELETE RETURNING is not supported by this provider yet.',
                'NOT_SUPPORTED',
                { provider: 'mssql' }
            );
        }
    }

    async insert(
        table: QualifiedObjectName,
        data: Record<string, unknown>,
        options?: CrudOptions
    ): Promise<CrudResult> {
        try {
            this.assertNoReturning(options);

            const columns = await this.getColumns(table);
            this.validateData(data, columns, 'INSERT');

            const filtered = this.filterGeneratedColumns(data, columns);
            const qualified = this.qualify(table);
            if (options?.executor) {
                const names = Object.keys(filtered);
                const values: unknown[] = [];
                const expressions = names.map(name => {
                    const value = filtered[name];
                    const column = columns.find(item => item.name.toLowerCase() === name.toLowerCase())!;
                    if (value === '__GETDATE__') {
                        if (!this.isDateTimeType(column.dataType)) {
                            throw new DatabaseError(`GETDATE() is invalid for column ${name}.`, 'INVALID_ARGUMENT', { provider: 'mssql' });
                        }
                        return 'GETDATE()';
                    }
                    values.push(this.normalizeValue(value));
                    return `@p${values.length - 1}`;
                });
                const target = this.quotedTable(table);
                const query = names.length
                    ? `INSERT INTO ${target} (${names.map(name => this.quoteIdentifier(name)).join(', ')}) VALUES (${expressions.join(', ')})`
                    : `INSERT INTO ${target} DEFAULT VALUES`;
                return options.executor.execute(query, values);
            }

            const affected = await insertTableRow(
                this.config,
                qualified,
                filtered,
                this.mapColumns(columns)
            );

            return { rowsAffected: affected };
        } catch (error) {
            throw toDatabaseError(error, 'INSERT', 'QUERY_FAILED');
        }
    }

    async update(
        table: QualifiedObjectName,
        data: Record<string, unknown>,
        where: Record<string, unknown>,
        options?: CrudOptions
    ): Promise<CrudResult> {
        try {
            this.assertNoReturning(options);

            const columns = await this.getColumns(table);
            const primaryKeyColumns = await this.getPrimaryKeys(table);

            this.validateData(data, columns, 'UPDATE');
            const updateData = Object.fromEntries(
                Object.entries(data).filter(([, value]) => value !== undefined)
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

            for (const key of Object.keys(updateData)) {
                if (generated.has(key.toLowerCase())) {
                    throw new DatabaseError(
                        `Cannot update generated column "${key}".`,
                        'NOT_SUPPORTED',
                        { provider: 'mssql' }
                    );
                }
            }

            if (Object.keys(updateData).length === 0) {
                throw new DatabaseError(
                    'UPDATE requires at least one column to change.',
                    'INVALID_ARGUMENT',
                    { provider: 'mssql' }
                );
            }

            const originalRow = await this.resolveWhere(
                where,
                primaryKeyColumns,
                columns
            );
            const qualified = this.qualify(table);

            if (options?.executor) {
                const target = this.quotedTable(table);
                const values: unknown[] = [];
                const assignments = Object.entries(updateData).map(([key, value]) => {
                    const column = columns.find(item => item.name.toLowerCase() === key.toLowerCase())!;
                    if (value === '__GETDATE__') {
                        if (!this.isDateTimeType(column.dataType)) {
                            throw new DatabaseError(`GETDATE() is invalid for column ${key}.`, 'INVALID_ARGUMENT', { provider: 'mssql' });
                        }
                        return `${this.quoteIdentifier(key)} = GETDATE()`;
                    }
                    const parameter = `@p${values.length}`;
                    values.push(this.normalizeValue(value));
                    return `${this.quoteIdentifier(key)} = ${parameter}`;
                });
                const conditions = Object.entries(originalRow).map(([key, value]) => {
                    if (value === null) {
                        return `${this.quoteIdentifier(key)} IS NULL`;
                    }
                    const parameter = `@p${values.length}`;
                    values.push(this.normalizeValue(value));
                    return `${this.quoteIdentifier(key)} = ${parameter}`;
                });
                const result = await options.executor.execute(
                    `UPDATE ${primaryKeyColumns.length ? '' : 'TOP (1) '}${target} SET ${assignments.join(', ')} WHERE ${conditions.join(' AND ')}`,
                    values
                );
                if (primaryKeyColumns.length && result.rowsAffected > 1) {
                    throw new DatabaseError('UPDATE affected more than one row for a primary key.', 'QUERY_FAILED', { provider: 'mssql' });
                }
                return result;
            }

            const affected = await updateTableRow(
                this.config,
                qualified,
                originalRow,
                updateData as LegacyRow,
                primaryKeyColumns
            );

            return { rowsAffected: affected };
        } catch (error) {
            throw toDatabaseError(error, 'UPDATE', 'QUERY_FAILED');
        }
    }

    async delete(
        table: QualifiedObjectName,
        where: Record<string, unknown>,
        options?: CrudOptions
    ): Promise<CrudResult> {
        try {
            this.assertNoReturning(options);

            const columns = await this.getColumns(table);
            const primaryKeyColumns = await this.getPrimaryKeys(table);
            const originalRow = await this.resolveWhere(
                where,
                primaryKeyColumns,
                columns
            );
            const qualified = this.qualify(table);

            if (options?.executor) {
                const target = this.quotedTable(table);
                const values: unknown[] = [];
                const conditions = Object.entries(originalRow).map(([key, value]) => {
                    if (value === null) {
                        return `${this.quoteIdentifier(key)} IS NULL`;
                    }
                    const parameter = `@p${values.length}`;
                    values.push(this.normalizeValue(value));
                    return `${this.quoteIdentifier(key)} = ${parameter}`;
                });
                const result = await options.executor.execute(
                    `DELETE ${primaryKeyColumns.length ? '' : 'TOP (1) '}FROM ${target} WHERE ${conditions.join(' AND ')}`,
                    values
                );
                if (primaryKeyColumns.length && result.rowsAffected > 1) {
                    throw new DatabaseError('DELETE affected more than one row for a primary key.', 'QUERY_FAILED', { provider: 'mssql' });
                }
                return result;
            }

            const affected = await deleteTableRow(
                this.config,
                qualified,
                originalRow,
                primaryKeyColumns
            );

            return { rowsAffected: affected };
        } catch (error) {
            throw toDatabaseError(error, 'DELETE', 'QUERY_FAILED');
        }
    }
}