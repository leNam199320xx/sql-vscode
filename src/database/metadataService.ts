
import * as sql from 'mssql';

import type {
    NamedSqlConfig,
    ColumnSchema
} from './types';

import {
    getOrCreatePool
} from './connectionPool';

function quoteDatabaseName(database: string): string {
    return `[${database.trim().replace(/[\[\]]/g, '')}]`;
}

export async function fetchDatabaseList(
    cfg: NamedSqlConfig
): Promise<string[]> {
    const pool = await getOrCreatePool(cfg);
    const result = await pool.request().query(`
        SELECT name
        FROM sys.databases
        WHERE state_desc = 'ONLINE'
          AND HAS_DBACCESS(name) = 1
        ORDER BY name
    `);

    return result.recordset.map((row: any) => String(row.name));
}

export async function fetchTableListInDatabase(
    cfg: NamedSqlConfig,
    database: string
): Promise<string[]> {
    const pool = await getOrCreatePool(cfg);
    const db = quoteDatabaseName(database);
    const result = await pool.request().query(`
        SELECT TABLE_SCHEMA + '.' + TABLE_NAME AS FullTableName
        FROM ${db}.INFORMATION_SCHEMA.TABLES
        WHERE TABLE_TYPE = 'BASE TABLE'
        ORDER BY TABLE_SCHEMA, TABLE_NAME
    `);

    return result.recordset.map((row: any) =>
        String(row.FullTableName)
    );
}

export async function fetchTableColumnsInDatabase(
    cfg: NamedSqlConfig,
    database: string,
    tableName: string
): Promise<Array<{ name: string; dataType: string }>> {
    const pool = await getOrCreatePool(cfg);
    const parts = tableName.split('.');
    const schema = parts.length > 1
        ? parts[parts.length - 2].replace(/[\[\]]/g, '')
        : 'dbo';
    const table = parts[parts.length - 1].replace(/[\[\]]/g, '');
    const db = quoteDatabaseName(database);
    const request = pool.request();
    request.input('schema', sql.NVarChar, schema);
    request.input('table', sql.NVarChar, table);
    const result = await request.query(`
        SELECT COLUMN_NAME AS name, DATA_TYPE AS dataType
        FROM ${db}.INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = @schema
          AND TABLE_NAME = @table
        ORDER BY ORDINAL_POSITION
    `);

    return result.recordset.map((row: any) => ({
        name: String(row.name),
        dataType: String(row.dataType)
    }));
}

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
        ? parts[parts.length - 2].replace(/[\[\]]/g, '')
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
        ? parts[parts.length - 2].replace(/[\[\]]/g, '')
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
/**
 * Lấy danh sách View thuộc Database hiện tại.
 */
export async function fetchViewList(
    cfg: NamedSqlConfig
): Promise<string[]> {
    const pool = await getOrCreatePool(cfg);

    const result = await pool.request().query(`
        SELECT
            s.name + '.' + v.name AS FullViewName
        FROM sys.views v
        INNER JOIN sys.schemas s
            ON v.schema_id = s.schema_id
        WHERE v.is_ms_shipped = 0
        ORDER BY s.name, v.name
    `);

    return result.recordset.map(
        (row: any) => row.FullViewName
    );
}

/**
 * Lấy danh sách Stored Procedure thuộc Database hiện tại.
 */
export async function fetchStoredProcedureList(
    cfg: NamedSqlConfig
): Promise<string[]> {
    const pool = await getOrCreatePool(cfg);

    const result = await pool.request().query(`
        SELECT
            s.name + '.' + p.name AS FullProcedureName
        FROM sys.procedures p
        INNER JOIN sys.schemas s
            ON p.schema_id = s.schema_id
        WHERE p.is_ms_shipped = 0
        ORDER BY s.name, p.name
    `);

    return result.recordset.map(
        (row: any) => row.FullProcedureName
    );
}

/**
 * Lấy nội dung định nghĩa SQL của View.
 */
export async function fetchViewDefinition(
    cfg: NamedSqlConfig,
    viewName: string
): Promise<string | null> {
    const pool = await getOrCreatePool(cfg);
    const parts = viewName.split('.');
    const schema = parts.length > 1
        ? parts[0].replace(/[\[\]]/g, '')
        : 'dbo';
    const name = parts[parts.length - 1].replace(/[\[\]]/g, '');

    const result = await pool.request()
        .input('schema', sql.NVarChar, schema)
        .input('name', sql.NVarChar, name)
        .query(`
            SELECT m.definition
            FROM sys.views v
            INNER JOIN sys.schemas s
                ON v.schema_id = s.schema_id
            LEFT JOIN sys.sql_modules m
                ON v.object_id = m.object_id
            WHERE s.name = @schema
                AND v.name = @name
        `);

    return result.recordset[0]?.definition ?? null;
}

/**
 * Lấy nội dung định nghĩa SQL của Stored Procedure.
 */
export async function fetchStoredProcedureDefinition(
    cfg: NamedSqlConfig,
    procedureName: string
): Promise<string | null> {
    const pool = await getOrCreatePool(cfg);
    const parts = procedureName.split('.');
    const schema = parts.length > 1
        ? parts[0].replace(/[\[\]]/g, '')
        : 'dbo';
    const name = parts[parts.length - 1].replace(/[\[\]]/g, '');

    const result = await pool.request()
        .input('schema', sql.NVarChar, schema)
        .input('name', sql.NVarChar, name)
        .query(`
            SELECT m.definition
            FROM sys.procedures p
            INNER JOIN sys.schemas s
                ON p.schema_id = s.schema_id
            LEFT JOIN sys.sql_modules m
                ON p.object_id = m.object_id
            WHERE s.name = @schema
                AND p.name = @name
                AND p.is_ms_shipped = 0
        `);

    return result.recordset[0]?.definition ?? null;
}
/**
 * Lấy danh sách bảng được Stored Procedure tham chiếu.
 */
export async function fetchStoredProcedureTableList(
    cfg: NamedSqlConfig,
    procedureName: string
): Promise<string[]> {
    const pool = await getOrCreatePool(cfg);

    const parts = procedureName.split('.');
    const schema = parts.length > 1
        ? parts[0].replace(/[\[\]]/g, '')
        : 'dbo';

    const name = parts[parts.length - 1]
        .replace(/[\[\]]/g, '');

    const qualifiedName =
        `[${schema.replace(/]/g, ']]')}].[${name.replace(/]/g, ']]')}]`;

    const result = await pool.request()
        .input('qualifiedName', sql.NVarChar, qualifiedName)
        .query(`
            SELECT DISTINCT
                s.name + '.' + t.name AS FullTableName
            FROM sys.dm_sql_referenced_entities(
                @qualifiedName,
                'OBJECT'
            ) d
            INNER JOIN sys.tables t
                ON d.referenced_id = t.object_id
            INNER JOIN sys.schemas s
                ON t.schema_id = s.schema_id
            ORDER BY FullTableName
        `);

    return result.recordset.map(
        (row: any) => row.FullTableName
    );
}