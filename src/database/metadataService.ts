
import * as sql from 'mssql';

import type {
    NamedSqlConfig,
    ColumnSchema
} from './types';

import {
    getOrCreatePool
} from './connectionPool';

/**
 * Lấy danh sách các bảng thuộc Database hiện tại.
 */
export async function fetchTableList(
    cfg: NamedSqlConfig
): Promise<string[]> {
    const pool = await getOrCreatePool(cfg);

    const result = await pool.request().query(`
        SELECT
            TABLE_SCHEMA + '.' + TABLE_NAME AS FullTableName
        FROM INFORMATION_SCHEMA.TABLES
        WHERE TABLE_TYPE = 'BASE TABLE'
        ORDER BY TABLE_SCHEMA, TABLE_NAME
    `);

    return result.recordset.map(
        (row: any) => row.FullTableName
    );
}

/**
 * Lấy danh sách Primary Key của một bảng.
 */
export async function fetchPrimaryKeys(
    cfg: NamedSqlConfig,
    tableName: string
): Promise<string[]> {
    const pool = await getOrCreatePool(cfg);

    const parts = tableName.split('.');

    const schema = parts.length > 1
        ? parts[0].replace(/[\[\]]/g, '')
        : 'dbo';

    const table = parts[parts.length - 1]
        .replace(/[\[\]]/g, '');

    const result = await pool.request()
        .input('schema', sql.NVarChar, schema)
        .input('table', sql.NVarChar, table)
        .query(`
            SELECT kcu.COLUMN_NAME
            FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
            JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu
                ON tc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME
                AND tc.TABLE_SCHEMA = kcu.TABLE_SCHEMA
                AND tc.TABLE_NAME = kcu.TABLE_NAME
            WHERE tc.CONSTRAINT_TYPE = 'PRIMARY KEY'
                AND tc.TABLE_SCHEMA = @schema
                AND tc.TABLE_NAME = @table
            ORDER BY kcu.ORDINAL_POSITION
        `);

    return result.recordset.map(
        (row: any) => row.COLUMN_NAME
    );
}

/**
 * Lấy metadata các cột trong bảng:
 * - Tên cột
 * - Data type
 * - Nullable
 * - Identity
 */
export async function fetchTableSchema(
    cfg: NamedSqlConfig,
    tableName: string
): Promise<ColumnSchema[]> {
    const pool = await getOrCreatePool(cfg);

    const parts = tableName.split('.');

    const schema = parts.length > 1
        ? parts[0].replace(/[\[\]]/g, '')
        : 'dbo';

    const table = parts[parts.length - 1]
        .replace(/[\[\]]/g, '');

    const result = await pool.request()
        .input('schema', sql.NVarChar, schema)
        .input('table', sql.NVarChar, table)
        .query(`
            
SELECT
    c.name AS columnName,
    t.name AS dataType,
    c.is_nullable AS isNullable,
    c.is_identity AS isIdentity,
    c.is_computed AS isComputed,

    CAST(
        CASE
            WHEN dc.object_id IS NULL THEN 0
            ELSE 1
        END AS bit
    ) AS hasDefault,

    CAST(
        CASE
            WHEN t.name IN ('timestamp', 'rowversion') THEN 1
            ELSE 0
        END AS bit
    ) AS isRowVersion

FROM sys.columns c

JOIN sys.types t
    ON c.user_type_id = t.user_type_id

JOIN sys.tables tb
    ON c.object_id = tb.object_id

JOIN sys.schemas s
    ON tb.schema_id = s.schema_id

LEFT JOIN sys.default_constraints dc
    ON dc.parent_object_id = c.object_id
    AND dc.parent_column_id = c.column_id

WHERE
    s.name = @schema
    AND tb.name = @table

ORDER BY c.column_id;

        `);

    return result.recordset as ColumnSchema[];
}
