
import * as sql from 'mssql';

import type {
    NamedSqlConfig,
    ColumnSchema
} from './types';

import {
    getOrCreatePool
} from './connectionPool';

import {
    invalidateTableCache
} from './queryCache';

import {
    quoteTableName
} from './sqlIdentifiers';

/**
 * Chuẩn hóa tên cột SQL Server.
 */
function quoteColumnName(columnName: string): string {
    return `[${columnName.replace(/[\[\]]/g, '')}]`;
}

/**
 * Chuyển chuỗi ISO Date nhận từ Webview thành Date.
 */
function normalizeDateValue(value: any): any {
    if (
        typeof value === 'string' &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)
    ) {
        return new Date(value);
    }

    return value;
}

/**
 * Thêm mới một dòng (INSERT).
 *
 * - Tự động bỏ qua cột IDENTITY.
 * - Bỏ qua undefined để SQL Server sử dụng DEFAULT.
 * - Hỗ trợ NULL.
 * - Hỗ trợ GETDATE() thông qua token __GETDATE__.
 */
export async function insertTableRow(
    cfg: NamedSqlConfig,
    tableName: string,
    rowValues: Record<string, any>,
    schemas: ColumnSchema[]
): Promise<number> {
    const pool = await getOrCreatePool(cfg);

    const safeTableName = quoteTableName(tableName);

    const identityCols = new Set(
        schemas
            .filter(schema => schema.isIdentity)
            .map(schema => schema.columnName.toLowerCase())
    );

    const request = pool.request();

    const cols: string[] = [];
    const vals: string[] = [];

    let idx = 0;

    for (const [col, val] of Object.entries(rowValues)) {
        // Không truyền cột Identity.
        if (identityCols.has(col.toLowerCase())) {
            continue;
        }

        // Bỏ qua undefined để SQL Server sử dụng DEFAULT.
        if (val === undefined) {
            continue;
        }

        const safeCol = quoteColumnName(col);

        cols.push(safeCol);

        if (val === '__GETDATE__') {
            vals.push('GETDATE()');
        } else if (val === null) {
            vals.push('NULL');
        } else {
            const paramName = `ins_${idx++}`;

            const parsedVal = normalizeDateValue(val);

            request.input(paramName, parsedVal);

            vals.push(`@${paramName}`);
        }
    }

    // Bảng chỉ có cột IDENTITY hoặc không có giá trị INSERT.
    if (cols.length === 0) {
        const result = await request.query(
            `INSERT INTO ${safeTableName} DEFAULT VALUES`
        );

        invalidateTableCache(cfg, tableName);

        return result.rowsAffected[0] || 0;
    }

    const query = `
        INSERT INTO ${safeTableName}
            (${cols.join(', ')})
        VALUES
            (${vals.join(', ')})
    `;

    const result = await request.query(query);

    invalidateTableCache(cfg, tableName);

    return result.rowsAffected[0] || 0;
}

/**
 * Cập nhật một dòng (UPDATE).
 *
 * - Có Primary Key: WHERE theo các cột khóa chính.
 * - Không có Primary Key: WHERE theo giá trị gốc của các cột.
 * - Dùng TOP (1) nếu bảng không có Primary Key.
 */
export async function updateTableRow(
    cfg: NamedSqlConfig,
    tableName: string,
    originalRow: Record<string, any>,
    updatedValues: Record<string, any>,
    primaryKeys: string[]
): Promise<number> {
    const pool = await getOrCreatePool(cfg);

    const safeTableName = quoteTableName(tableName);

    const request = pool.request();

    const setClauses: string[] = [];
    const whereClauses: string[] = [];

    // 1. Xây dựng SET.
    let setIdx = 0;

    for (const [col, newVal] of Object.entries(updatedValues)) {
        const safeCol = quoteColumnName(col);

        if (newVal === '__GETDATE__') {
            setClauses.push(`${safeCol} = GETDATE()`);
            continue;
        }

        if (newVal === null) {
            setClauses.push(`${safeCol} = NULL`);
            continue;
        }

        const paramName = `set_${setIdx++}`;

        const parsedVal = normalizeDateValue(newVal);

        request.input(paramName, parsedVal);

        setClauses.push(
            `${safeCol} = @${paramName}`
        );
    }

    if (setClauses.length === 0) {
        return 0;
    }

    // 2. Xác định các cột WHERE.
    const whereColumns = Object.keys(originalRow);
    const primaryKeySet = new Set(primaryKeys.map(key => key.toLowerCase()));

    if (primaryKeys.length > 0) {
        for (const key of primaryKeys) {
            const entry = Object.entries(originalRow).find(
                ([column]) => column.toLowerCase() === key.toLowerCase()
            );
            if (!entry || entry[1] === null || entry[1] === undefined) {
                throw new Error(`Primary Key "${key}" must have a non-null value.`);
            }
        }
    }

    let whereIdx = 0;

    for (const col of whereColumns) {
        const safeCol = quoteColumnName(col);
        const origVal = originalRow[col];

        if (origVal === undefined) {
            throw new Error(`WHERE value for column ${col} must not be undefined.`);
        }
        if (primaryKeySet.has(col.toLowerCase()) && origVal === null) {
            throw new Error(`Primary Key "${col}" must not be NULL.`);
        }

        if (
            origVal !== null &&
            typeof origVal === 'object' &&
            !(origVal instanceof Date) &&
            !Buffer.isBuffer(origVal)
        ) {
            if (primaryKeySet.has(col.toLowerCase())) {
                throw new Error(`Primary Key "${col}" has an unsupported object value.`);
            }
            if (primaryKeys.length > 0) {
                continue;
            }
            throw new Error(`Không thể tạo WHERE an toàn cho cột ${col}.`);
        }

        if (origVal === null) {
            whereClauses.push(`${safeCol} IS NULL`);
        } else {
            const paramName = `where_${whereIdx++}`;
            request.input(paramName, normalizeDateValue(origVal));
            whereClauses.push(`${safeCol} = @${paramName}`);
        }
    }

    if (whereClauses.length === 0) {
        throw new Error(
            'Không xác định được điều kiện WHERE hợp lệ để cập nhật dòng.'
        );
    }

    // 3. Xây dựng câu UPDATE.
    const topClause = primaryKeys.length > 0
        ? ''
        : 'TOP (1)';

    const query = `
        UPDATE ${topClause} ${safeTableName}
        SET ${setClauses.join(', ')}
        WHERE ${whereClauses.join(' AND ')}
    `;

    const result = await request.query(query);

    // 4. Xóa Cache sau khi cập nhật thành công.
    invalidateTableCache(cfg, tableName);

    return result.rowsAffected[0] || 0;
}

/**
 * Xóa một dòng (DELETE).
 *
 * - Có Primary Key: WHERE theo Primary Key.
 * - Không có Primary Key: WHERE theo các cột của dòng gốc.
 * - Dùng TOP (1) nếu bảng không có Primary Key.
 */
export async function deleteTableRow(
    cfg: NamedSqlConfig,
    tableName: string,
    originalRow: Record<string, any>,
    primaryKeys: string[]
): Promise<number> {
    const pool = await getOrCreatePool(cfg);

    const safeTableName = quoteTableName(tableName);

    const request = pool.request();

    const whereClauses: string[] = [];

    const whereColumns = Object.keys(originalRow);
    const primaryKeySet = new Set(primaryKeys.map(key => key.toLowerCase()));

    if (primaryKeys.length > 0) {
        for (const key of primaryKeys) {
            const entry = Object.entries(originalRow).find(
                ([column]) => column.toLowerCase() === key.toLowerCase()
            );
            if (!entry || entry[1] === null || entry[1] === undefined) {
                throw new Error(`Primary Key "${key}" must have a non-null value.`);
            }
        }
    }

    let whereIdx = 0;

    for (const col of whereColumns) {
        const safeCol = quoteColumnName(col);
        const origVal = originalRow[col];

        if (origVal === undefined) {
            throw new Error(`WHERE value for column ${col} must not be undefined.`);
        }
        if (primaryKeySet.has(col.toLowerCase()) && origVal === null) {
            throw new Error(`Primary Key "${col}" must not be NULL.`);
        }

        if (
            origVal !== null &&
            typeof origVal === 'object' &&
            !(origVal instanceof Date) &&
            !Buffer.isBuffer(origVal)
        ) {
            if (primaryKeySet.has(col.toLowerCase())) {
                throw new Error(`Primary Key "${col}" has an unsupported object value.`);
            }
            if (primaryKeys.length > 0) {
                continue;
            }
            throw new Error(`Không thể tạo WHERE an toàn cho cột ${col}.`);
        }

        if (origVal === null) {
            whereClauses.push(`${safeCol} IS NULL`);
        } else {
            const paramName = `del_${whereIdx++}`;
            request.input(paramName, normalizeDateValue(origVal));
            whereClauses.push(`${safeCol} = @${paramName}`);
        }
    }

    if (whereClauses.length === 0) {
        throw new Error(
            'Không xác định được điều kiện WHERE hợp lệ để xóa dòng.'
        );
    }

    const topClause = primaryKeys.length > 0
        ? ''
        : 'TOP (1)';

    const query = `
        DELETE ${topClause}
        FROM ${safeTableName}
        WHERE ${whereClauses.join(' AND ')}
    `;

    const result = await request.query(query);

    // Xóa Cache sau khi DELETE thành công.
    invalidateTableCache(cfg, tableName);

    return result.rowsAffected[0] || 0;
}

export interface TableChanges {
    creates: Record<string, any>[];

    edits: Array<{
        originalRow: Record<string, any>;
        updatedValues: Record<string, any>;
    }>;

    deletes: Record<string, any>[];
}

export interface TableSaveResult {
    inserted: number;
    updated: number;
    deleted: number;
}

function q8QuoteTableName(tableName: string): string {
    return quoteTableName(tableName);
}

function q8QuoteColumnName(columnName: string): string {
    if (!columnName) {
        throw new Error('Tên cột không hợp lệ.');
    }

    return `[${columnName.replace(/]/g, ']]')}]`;
}

function q8BuildSchemaMap(
    schemas: ColumnSchema[]
): Map<string, ColumnSchema> {
    const map = new Map<string, ColumnSchema>();

    for (const schema of schemas) {
        const key = schema.columnName.toLowerCase();

        if (map.has(key)) {
            throw new Error(
                `Schema có tên cột trùng lặp: ${schema.columnName}`
            );
        }

        map.set(key, schema);
    }

    if (map.size === 0) {
        throw new Error('Không có metadata schema hợp lệ.');
    }

    return map;
}

/**
 * Chuẩn hóa tên cột từ Webview theo schema thật.
 * Không cho phép cột ngoài bảng.
 */
function q8NormalizeRow(
    row: Record<string, any>,
    schemaMap: Map<string, ColumnSchema>,
    operation: string
): Record<string, any> {
    if (
        !row ||
        typeof row !== 'object' ||
        Array.isArray(row)
    ) {
        throw new Error(`${operation}: Dữ liệu dòng không hợp lệ.`);
    }

    const normalized: Record<string, any> = {};

    for (const [inputName, value] of Object.entries(row)) {
        const schema = schemaMap.get(inputName.toLowerCase());

        if (!schema) {
            throw new Error(
                `${operation}: Cột không tồn tại: ${inputName}`
            );
        }

        if (
            Object.prototype.hasOwnProperty.call(
                normalized,
                schema.columnName
            )
        ) {
            throw new Error(
                `${operation}: Cột bị trùng: ${schema.columnName}`
            );
        }

        normalized[schema.columnName] = value;
    }

    return normalized;
}

function q8IsGeneratedColumn(schema: ColumnSchema): boolean {
    const type = schema.dataType.toLowerCase();

    return (
        schema.isIdentity ||
        schema.isComputed === true ||
        schema.isRowVersion === true ||
        type === 'timestamp' ||
        type === 'rowversion'
    );
}

function q8NormalizeDate(value: any): any {
    if (
        typeof value === 'string' &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)
    ) {
        const date = new Date(value);

        if (Number.isNaN(date.getTime())) {
            throw new Error('Giá trị ngày giờ không hợp lệ.');
        }

        return date;
    }

    return value;
}

function q8IsDateTimeType(dataType: string): boolean {
    return [
        'date',
        'datetime',
        'datetime2',
        'smalldatetime',
        'datetimeoffset',
        'time'
    ].includes(dataType.toLowerCase());
}

function q8GetAffectedRows(result: sql.IResult<any>): number {
    return result.rowsAffected?.[0] || 0;
}

/**
 * Xây dựng WHERE:
 *
 * - Có PK: sử dụng toàn bộ PK, hỗ trợ Composite PK.
 * - Không có PK: fallback theo các cột scalar của dòng gốc,
 *   giới hạn TOP (1) như cơ chế hiện tại.
 */
function q8BuildWhere(
    request: sql.Request,
    originalRow: Record<string, any>,
    primaryKeys: string[],
    schemaMap: Map<string, ColumnSchema>
): {
    clauses: string[];
    topClause: string;
} {
    const clauses: string[] = [];

    const normalized = q8NormalizeRow(
        originalRow,
        schemaMap,
        'WHERE'
    );

    const keys = primaryKeys.map(key => {
        const schema = schemaMap.get(key.toLowerCase());

        if (!schema) {
            throw new Error(
                `Primary Key không tồn tại trong schema: ${key}`
            );
        }

        return schema.columnName;
    });

    const hasPrimaryKey = keys.length > 0;
    const primaryKeySet = new Set(keys.map(key => key.toLowerCase()));

    if (hasPrimaryKey) {
        for (const key of keys) {
            if (!Object.prototype.hasOwnProperty.call(normalized, key)) {
                throw new Error(`Thiếu giá trị Primary Key "${key}".`);
            }
            if (normalized[key] === null || normalized[key] === undefined) {
                throw new Error(`Primary Key "${key}" không được NULL hoặc thiếu giá trị.`);
            }
        }
    }

    const whereColumns = Object.keys(normalized);
    let parameterIndex = 0;

    for (const columnName of whereColumns) {
        const value = normalized[columnName];

        if (value === undefined) {
            throw new Error(
                `WHERE value for column ${columnName} không được undefined.`
            );
        }

        if (primaryKeySet.has(columnName.toLowerCase()) && value === null) {
            throw new Error(
                `Primary Key ${columnName} không được NULL hoặc thiếu giá trị.`
            );
        }

        const safeColumn = q8QuoteColumnName(columnName);

        if (value === null) {
            clauses.push(`${safeColumn} IS NULL`);
            continue;
        }

        // Với bảng có PK, bỏ qua cột object không thể so sánh ổn định;
        // các giá trị scalar vẫn được dùng để phát hiện concurrent update.
        if (
            value !== null &&
            typeof value === 'object' &&
            !(value instanceof Date) &&
            !Buffer.isBuffer(value)
        ) {
            if (primaryKeySet.has(columnName.toLowerCase())) {
                throw new Error(`Primary Key "${columnName}" has an unsupported object value.`);
            }
            if (hasPrimaryKey) {
                continue;
            }

            throw new Error(
                `Không thể tạo WHERE an toàn cho cột ${columnName} khi bảng không có Primary Key.`
            );
        }

        const parameterName = `q8_where_${parameterIndex++}`;

        request.input(
            parameterName,
            q8NormalizeDate(value)
        );

        clauses.push(
            `${safeColumn} = @${parameterName}`
        );
    }

    if (clauses.length === 0) {
        throw new Error(
            'Không thể xây dựng điều kiện WHERE an toàn.'
        );
    }

    return {
        clauses,
        topClause: hasPrimaryKey ? '' : 'TOP (1)'
    };
}

async function q8InsertRow(
    transaction: sql.Transaction,
    tableName: string,
    rowValues: Record<string, any>,
    schemaMap: Map<string, ColumnSchema>
): Promise<number> {
    const row = q8NormalizeRow(
        rowValues,
        schemaMap,
        'INSERT'
    );

    const request = new sql.Request(transaction);

    const columns: string[] = [];
    const values: string[] = [];

    let parameterIndex = 0;

    for (const [columnName, value] of Object.entries(row)) {
        const schema = schemaMap.get(columnName.toLowerCase())!;

        // Không truyền các cột SQL Server tự sinh.
        if (q8IsGeneratedColumn(schema)) {
            continue;
        }

        // undefined: không đưa cột vào INSERT để SQL dùng DEFAULT.
        if (value === undefined) {
            continue;
        }

        const safeColumn = q8QuoteColumnName(columnName);

        columns.push(safeColumn);

        if (value === null) {
            values.push('NULL');
            continue;
        }

        if (value === '__GETDATE__') {
            if (!q8IsDateTimeType(schema.dataType)) {
                throw new Error(
                    `GETDATE() không hợp lệ với cột ${columnName}.`
                );
            }

            values.push('GETDATE()');
            continue;
        }

        const parameterName = `q8_insert_${parameterIndex++}`;

        request.input(
            parameterName,
            q8NormalizeDate(value)
        );

        values.push(`@${parameterName}`);
    }

    const safeTable = q8QuoteTableName(tableName);

    const query = columns.length === 0
        ? `INSERT INTO ${safeTable} DEFAULT VALUES`
        : `
            INSERT INTO ${safeTable}
                (${columns.join(', ')})
            VALUES
                (${values.join(', ')})
        `;

    const result = await request.query(query);
    const affected = q8GetAffectedRows(result);

    if (affected < 1) {
        throw new Error(
            `INSERT không tạo được bản ghi trong ${tableName}.`
        );
    }

    return affected;
}

async function q8UpdateRow(
    transaction: sql.Transaction,
    tableName: string,
    originalRow: Record<string, any>,
    updatedValues: Record<string, any>,
    primaryKeys: string[],
    schemaMap: Map<string, ColumnSchema>
): Promise<number> {
    const original = q8NormalizeRow(
        originalRow,
        schemaMap,
        'UPDATE'
    );

    const updates = q8NormalizeRow(
        updatedValues,
        schemaMap,
        'UPDATE'
    );

    const normalizedPrimaryKeys = new Set(
        primaryKeys.map(key => key.toLowerCase())
    );

    const request = new sql.Request(transaction);

    const setClauses: string[] = [];

    let parameterIndex = 0;

    for (const [columnName, value] of Object.entries(updates)) {
        if (value === undefined) {
            continue;
        }

        const schema = schemaMap.get(columnName.toLowerCase())!;

        if (
            normalizedPrimaryKeys.has(columnName.toLowerCase()) ||
            q8IsGeneratedColumn(schema)
        ) {
            throw new Error(
                `Không được cập nhật Primary Key hoặc cột SQL tự sinh: ${columnName}.`
            );
        }

        const safeColumn = q8QuoteColumnName(columnName);

        if (value === null) {
            setClauses.push(`${safeColumn} = NULL`);
            continue;
        }

        if (value === '__GETDATE__') {
            if (!q8IsDateTimeType(schema.dataType)) {
                throw new Error(
                    `GETDATE() không hợp lệ với cột ${columnName}.`
                );
            }

            setClauses.push(`${safeColumn} = GETDATE()`);
            continue;
        }

        const parameterName = `q8_update_${parameterIndex++}`;

        request.input(
            parameterName,
            q8NormalizeDate(value)
        );

        setClauses.push(
            `${safeColumn} = @${parameterName}`
        );
    }

    if (setClauses.length === 0) {
        return 0;
    }

    const where = q8BuildWhere(
        request,
        original,
        primaryKeys,
        schemaMap
    );

    const safeTable = q8QuoteTableName(tableName);

    const query = `
        UPDATE ${where.topClause} ${safeTable}
        SET ${setClauses.join(', ')}
        WHERE ${where.clauses.join(' AND ')}
    `;

    const result = await request.query(query);
    const affected = q8GetAffectedRows(result);

    if (affected === 0) {
        throw new Error(
            'UPDATE không tìm thấy bản ghi. Dữ liệu có thể đã bị thay đổi hoặc xóa bởi người dùng khác.'
        );
    }

    if (affected > 1 && primaryKeys.length > 0) {
        throw new Error(
            'UPDATE ảnh hưởng nhiều hơn một dòng dù đã sử dụng Primary Key.'
        );
    }

    return affected;
}

async function q8DeleteRow(
    transaction: sql.Transaction,
    tableName: string,
    originalRow: Record<string, any>,
    primaryKeys: string[],
    schemaMap: Map<string, ColumnSchema>
): Promise<number> {
    const original = q8NormalizeRow(
        originalRow,
        schemaMap,
        'DELETE'
    );

    const request = new sql.Request(transaction);

    const where = q8BuildWhere(
        request,
        original,
        primaryKeys,
        schemaMap
    );

    const safeTable = q8QuoteTableName(tableName);

    const query = `
        DELETE ${where.topClause}
        FROM ${safeTable}
        WHERE ${where.clauses.join(' AND ')}
    `;

    const result = await request.query(query);
    const affected = q8GetAffectedRows(result);

    if (affected === 0) {
        throw new Error(
            'DELETE không tìm thấy bản ghi. Bản ghi có thể đã bị xóa trước đó.'
        );
    }

    if (affected > 1 && primaryKeys.length > 0) {
        throw new Error(
            'DELETE ảnh hưởng nhiều hơn một dòng dù đã sử dụng Primary Key.'
        );
    }

    return affected;
}

/**
 * Save toàn bộ thay đổi của một Grid trong một transaction.
 *
 * Thứ tự:
 * 1. INSERT
 * 2. UPDATE
 * 3. DELETE
 *
 * Nếu một thao tác lỗi:
 * - Rollback toàn bộ transaction.
 * - Không invalidate cache.
 * - Ném lỗi về Extension Host.
 */
export async function saveTableChanges(
    cfg: NamedSqlConfig,
    tableName: string,
    changes: TableChanges,
    schemas: ColumnSchema[],
    primaryKeys: string[]
): Promise<TableSaveResult> {
    const creates = Array.isArray(changes.creates)
        ? changes.creates
        : [];

    const edits = Array.isArray(changes.edits)
        ? changes.edits
        : [];

    const deletes = Array.isArray(changes.deletes)
        ? changes.deletes
        : [];

    const summary: TableSaveResult = {
        inserted: 0,
        updated: 0,
        deleted: 0
    };

    if (
        creates.length === 0 &&
        edits.length === 0 &&
        deletes.length === 0
    ) {
        return summary;
    }

    if (!tableName || !Array.isArray(schemas) || schemas.length === 0) {
        throw new Error('Không có đủ metadata để thực hiện CRUD.');
    }

    const schemaMap = q8BuildSchemaMap(schemas);

    // Kiểm tra các Primary Key ngay trước khi mở transaction.
    const normalizedPrimaryKeys = primaryKeys.map(
        key => schemaMap.get(key.toLowerCase())?.columnName
    );

    if (normalizedPrimaryKeys.some(key => !key)) {
        throw new Error(
            'Primary Key không khớp với schema của bảng.'
        );
    }

    if (
        new Set(
            normalizedPrimaryKeys.map(key => key!.toLowerCase())
        ).size !== normalizedPrimaryKeys.length
    ) {
        throw new Error('Primary Key có phần tử trùng lặp.');
    }

    const pool = await getOrCreatePool(cfg);
    const transaction = new sql.Transaction(pool);

    let transactionStarted = false;
    let transactionFinished = false;

    try {
        await transaction.begin();
        transactionStarted = true;

        // 1. INSERT
        for (const row of creates) {
            summary.inserted += await q8InsertRow(
                transaction,
                tableName,
                row,
                schemaMap
            );
        }

        // 2. UPDATE
        for (const item of edits) {
            if (
                !item ||
                !item.originalRow ||
                !item.updatedValues
            ) {
                throw new Error('Dữ liệu UPDATE không hợp lệ.');
            }

            summary.updated += await q8UpdateRow(
                transaction,
                tableName,
                item.originalRow,
                item.updatedValues,
                normalizedPrimaryKeys as string[],
                schemaMap
            );
        }

        // 3. DELETE
        for (const row of deletes) {
            summary.deleted += await q8DeleteRow(
                transaction,
                tableName,
                row,
                normalizedPrimaryKeys as string[],
                schemaMap
            );
        }

        await transaction.commit();
        transactionFinished = true;

        // Chỉ xóa cache sau khi transaction commit thành công.
        invalidateTableCache(cfg, tableName);

        return summary;

    } catch (error) {
        if (transactionStarted && !transactionFinished) {
            try {
                await transaction.rollback();
                transactionFinished = true;
            } catch (rollbackError) {
                console.error(
                    '[CRUD Transaction] Rollback failed:',
                    rollbackError
                );
                throw new AggregateError(
                    [error, rollbackError],
                    'SQL Server CRUD transaction failed and rollback also failed; verify database state before retrying.'
                );
            }
        }

        throw error;
    }
}
