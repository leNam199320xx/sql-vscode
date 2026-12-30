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
        primaryKeyColumns: string[]
    ): Promise<LegacyRow> {
        if (Object.keys(where).length === 0) {
            throw new DatabaseError(
                'UPDATE/DELETE requires a non-empty WHERE clause.',
                'INVALID_ARGUMENT',
                { provider: 'mssql' }
            );
        }

        for (const [key, value] of Object.entries(where)) {
            if (value === undefined) {
                throw new DatabaseError(
                    `WHERE value for "${key}" must not be undefined.`,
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

        const original: LegacyRow = {};

        for (const primaryKey of primaryKeyColumns) {
            const match = Object.keys(where).find(
                key => key.toLowerCase() === primaryKey.toLowerCase()
            );

            if (match !== undefined) {
                original[primaryKey] = where[match];
            }
        }

        return original;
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
                const values = names.map(name => filtered[name]);
                const target = this.quotedTable(table);
                const query = names.length
                    ? `INSERT INTO ${target} (${names.map(name => this.quoteIdentifier(name)).join(', ')}) VALUES (${values.map((_, i) => `@p${i}`).join(', ')})`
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
                primaryKeyColumns
            );
            const qualified = this.qualify(table);

            if (options?.executor) {
                const target = this.quotedTable(table);
                const values: unknown[] = [];
                const assignments = Object.entries(updateData).map(([key, value]) => {
                    const parameter = `@p${values.length}`;
                    values.push(value);
                    return `${this.quoteIdentifier(key)} = ${parameter}`;
                });
                const conditions = Object.entries(originalRow).map(([key, value]) => {
                    if (value === null) {
                        return `${this.quoteIdentifier(key)} IS NULL`;
                    }
                    const parameter = `@p${values.length}`;
                    values.push(value);
                    return `${this.quoteIdentifier(key)} = ${parameter}`;
                });
                return options.executor.execute(
                    `UPDATE ${target} SET ${assignments.join(', ')} WHERE ${conditions.join(' AND ')}`,
                    values
                );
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

            const primaryKeyColumns = await this.getPrimaryKeys(table);
            const originalRow = await this.resolveWhere(
                where,
                primaryKeyColumns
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
                    values.push(value);
                    return `${this.quoteIdentifier(key)} = ${parameter}`;
                });
                return options.executor.execute(
                    `DELETE FROM ${target} WHERE ${conditions.join(' AND ')}`,
                    values
                );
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