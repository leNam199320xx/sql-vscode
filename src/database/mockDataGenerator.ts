import type { ColumnSchema, NamedSqlConfig } from './types';

export interface MockDataOptions {
    rowCount: number;
    includeNullableValues?: boolean;
}

export interface MockDataResult {
    sql: string;
    rowCount: number;
    columns: string[];
    statements: string[];
}

function quoteIdentifier(provider: string, identifier: string): string {
    if (!identifier.trim()) {
        throw new Error('Tên cột/bảng không được để trống.');
    }
    if (provider === 'mssql') {
        return `[${identifier.replace(/]/g, ']]')}]`;
    }
    if (provider === 'mysql') {
        return `\x60${identifier.replace(/\x60/g, '\x60\x60')}\x60`;
    }
    return `"${identifier.replace(/"/g, '""')}"`;
}

function sqlLiteral(value: unknown, provider: string): string {
    if (value === null || value === undefined) {
        return 'NULL';
    }
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
            return 'NULL';
        }
        return String(value);
    }
    if (typeof value === 'boolean') {
        return provider === 'mssql' ? (value ? '1' : '0') : (value ? 'TRUE' : 'FALSE');
    }
    if (value instanceof Date) {
        return `'${value.toISOString().slice(0, 19).replace('T', ' ')}'`;
    }
    return `'${String(value).replace(/'/g, "''")}'`;
}

function makeValue(
    column: ColumnSchema,
    rowIndex: number,
    options: MockDataOptions
): unknown {
    const type = column.dataType.toLowerCase();
    const maxLength = typeof (column as any).maxLength === 'number'
        ? (column as any).maxLength
        : undefined;

    if (
        column.isNullable &&
        options.includeNullableValues !== false &&
        rowIndex % 10 === 9
    ) {
        return null;
    }

    if (/bit|bool/.test(type)) {
        return rowIndex % 2 === 0;
    }
    if (/tinyint|smallint|mediumint|int|serial|year/.test(type)) {
        return rowIndex + 1;
    }
    if (/bigint/.test(type)) {
        return String(BigInt(rowIndex + 1) * 1000n);
    }
    if (/decimal|numeric|money|real|float|double/.test(type)) {
        return Number(((rowIndex + 1) * 12.35).toFixed(2));
    }
    if (/date/.test(type) && !/datetime/.test(type)) {
        const date = new Date(Date.UTC(2024, 0, 1 + rowIndex));
        return date.toISOString().slice(0, 10);
    }
    if (/datetime|timestamp|time/.test(type)) {
        const date = new Date(Date.UTC(2024, 0, 1, 8, rowIndex % 60, 0));
        return date.toISOString().slice(0, 19).replace('T', ' ');
    }
    if (/uniqueidentifier|uuid/.test(type)) {
        const suffix = String(rowIndex + 1).padStart(12, '0');
        return `00000000-0000-4000-8000-${suffix}`;
    }
    if (/json|jsonb/.test(type)) {
        return JSON.stringify({ mock: true, index: rowIndex + 1 });
    }
    if (/binary|blob|bytea|image/.test(type)) {
        return 'MOCK_' + String(rowIndex + 1).padStart(6, '0');
    }

    const base = /email/.test(column.columnName.toLowerCase())
        ? `user${rowIndex + 1}@example.test`
        : /phone|mobile|tel/.test(column.columnName.toLowerCase())
            ? `090000${String(rowIndex + 1).padStart(4, '0')}`
            : /name/.test(column.columnName.toLowerCase())
                ? `Mock Name ${rowIndex + 1}`
                : /address/.test(column.columnName.toLowerCase())
                    ? `Mock Address ${rowIndex + 1}`
                    : /code|number|no/.test(column.columnName.toLowerCase())
                        ? `MOCK-${String(rowIndex + 1).padStart(6, '0')}`
                        : `Mock ${column.columnName} ${rowIndex + 1}`;

    return maxLength && maxLength > 0 ? base.slice(0, maxLength) : base;
}

export function generateMockInsertSql(
    config: Pick<NamedSqlConfig, 'provider'>,
    tableName: string,
    schema: ColumnSchema[],
    options: MockDataOptions
): MockDataResult {
    const rowCount = Math.floor(options.rowCount);
    if (!Number.isInteger(rowCount) || rowCount < 1 || rowCount > 10000) {
        throw new Error('Số dòng phải nằm trong khoảng 1–10.000.');
    }

    const parts = tableName.split('.').map(part => part.trim()).filter(Boolean);
    if (parts.length < 1 || parts.length > 3) {
        throw new Error('Tên bảng không hợp lệ. Dùng table, schema.table hoặc database.schema.table.');
    }

    const insertable = schema.filter(column =>
        !column.isIdentity &&
        !column.isComputed &&
        !column.isRowVersion &&
        !column.hasDefault
    );

    if (insertable.length === 0) {
        throw new Error('Bảng không có cột phù hợp để sinh dữ liệu (các cột đều tự sinh hoặc có default).');
    }

    const target = parts.map(part => quoteIdentifier(config.provider ?? 'mssql', part)).join('.');
    const columns = insertable.map(column => quoteIdentifier(config.provider ?? 'mssql', column.columnName));
    const statements: string[] = [];
    const batchSize = 500;

    for (let batchStart = 0; batchStart < rowCount; batchStart += batchSize) {
        const rows: string[] = [];
        const batchEnd = Math.min(batchStart + batchSize, rowCount);
        for (let index = batchStart; index < batchEnd; index++) {
        const values = insertable.map(column =>
            sqlLiteral(makeValue(column, index, options), config.provider ?? 'mssql')
        );
            rows.push(`    (${values.join(', ')})`);
        }
        statements.push([
            `INSERT INTO ${target} (${columns.join(', ')})`,
            'VALUES',
            rows.join(',\n')
        ].join('\n'));
    }

    const sql = [
        `-- Mock Data Generator: ${rowCount} rows in ${statements.length} batch(es)`,
        `-- Table: ${tableName}`,
        statements.map(statement => statement + ';').join('\n\n')
    ].join('\n');

    return {
        sql,
        rowCount,
        columns: insertable.map(column => column.columnName),
        statements
    };
}
