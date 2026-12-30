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

function quoteQualifiedTable(provider: string, tableName: string): string {
    const parts: string[] = [];
    let current = '';
    let quote: '[' | '"' | '`' | null = null;
    for (let index = 0; index < tableName.length; index++) {
        const char = tableName[index];
        if (quote) {
            const closing = quote === '[' ? ']' : quote;
            if (char === closing) {
                if (tableName[index + 1] === closing) {
                    current += closing;
                    index++;
                } else {
                    quote = null;
                }
            } else {
                current += char;
            }
            continue;
        }
        if ((char === '[' || char === '"' || char === '`') && current.trim() === '') {
            quote = char as '[' | '"' | '`';
            continue;
        }
        if (char === '.') {
            if (!current.trim()) {
                throw new Error('Tên bảng không hợp lệ.');
            }
            parts.push(current.trim());
            current = '';
            continue;
        }
        current += char;
    }
    if (quote || !current.trim()) {
        throw new Error('Tên bảng không hợp lệ hoặc chưa đóng quote.');
    }
    parts.push(current.trim());
    if (parts.length > 3) {
        throw new Error('Tên bảng không được vượt quá 3 phần.');
    }
    return parts.map(part => quoteIdentifier(provider, part)).join('.');
}

function columnLiteral(column: ColumnSchema, value: unknown, provider: string): string {
    const type = column.dataType.toLowerCase();
    if (value === null || !/binary|blob|bytea|image/.test(type)) {
        return sqlLiteral(value, provider);
    }
    const hex = String(value);
    if (provider === 'mssql') {
        return `0x${hex}`;
    }
    if (provider === 'postgres') {
        return `decode('${hex}', 'hex')`;
    }
    return `X'${hex}'`;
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
        return Buffer.from('MOCK_' + String(rowIndex + 1).padStart(6, '0')).toString('hex');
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

    if (maxLength && maxLength > 0 && base.length > maxLength) {
        return (rowIndex + 1).toString(36).toUpperCase().padStart(maxLength, '0').slice(-maxLength);
    }
    return base;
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

    const insertable = schema.filter(column =>
        !column.isIdentity &&
        !column.isComputed &&
        !column.isRowVersion &&
        !column.hasDefault
    );

    if (insertable.length === 0) {
        throw new Error('Bảng không có cột phù hợp để sinh dữ liệu (các cột đều tự sinh hoặc có default).');
    }

    const target = quoteQualifiedTable(config.provider ?? 'mssql', tableName);
    const columns = insertable.map(column => quoteIdentifier(config.provider ?? 'mssql', column.columnName));
    const statements: string[] = [];
    const batchSize = 500;

    for (let batchStart = 0; batchStart < rowCount; batchStart += batchSize) {
        const rows: string[] = [];
        const batchEnd = Math.min(batchStart + batchSize, rowCount);
        for (let index = batchStart; index < batchEnd; index++) {
            const values = insertable.map(column =>
            columnLiteral(column, makeValue(column, index, options), config.provider ?? 'mssql')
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
