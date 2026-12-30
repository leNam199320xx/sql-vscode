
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

export interface DatabaseObjectInfo {
    name: string;
    schema: string;
    type: 'table' | 'view';
}

export interface DatabaseRoutineInfo {
    name: string;
    schema: string;
    type: 'procedure' | 'function';
}

export interface DatabasePrimaryKeyInfo {
    name: string;
    columns: string[];
}

export interface DatabaseForeignKeyInfo {
    name: string;
    columns: string[];
    referencedSchema: string;
    referencedTable: string;
    referencedColumns: string[];
}

export interface DatabaseIndexInfo {
    name: string;
    columns: string[];
    isUnique: boolean;
    isPrimary: boolean;
}

function resolveTableName(
    tableName: string,
    schema?: string
): { schema: string; table: string } {
    const parts = tableName.trim().split('.');

    if (parts.length > 1) {
        return {
            schema: parts[parts.length - 2].replace(/[\[\]]/g, ''),
            table: parts[parts.length - 1].replace(/[\[\]]/g, '')
        };
    }

    return {
        schema: schema?.trim() ? schema.trim().replace(/[\[\]]/g, '') : 'dbo',
        table: parts[0].replace(/[\[\]]/g, '')
    };
}

export async function fetchSchemaList(
    cfg: NamedSqlConfig,
    database?: string
): Promise<string[]> {
    const pool = await getOrCreatePool(cfg);
    const source = database
        ? `${quoteDatabaseName(database)}.sys.schemas`
        : 'sys.schemas';

    const result = await pool.request().query(`
        SELECT s.name AS name
        FROM ${source} s
        WHERE s.schema_id > 4
          AND s.name NOT IN ('sys', 'INFORMATION_SCHEMA')
        ORDER BY s.name
    `);

    return result.recordset.map((row: any) => String(row.name));
}

export async function fetchTableObjects(
    cfg: NamedSqlConfig,
    database?: string,
    schema?: string
): Promise<DatabaseObjectInfo[]> {
    const pool = await getOrCreatePool(cfg);
    const source = database
        ? `${quoteDatabaseName(database)}.INFORMATION_SCHEMA.TABLES`
        : 'INFORMATION_SCHEMA.TABLES';
    const request = pool.request();
    let whereClause = '';

    if (schema) {
        request.input('schema', sql.NVarChar, schema);
        whereClause = ' AND TABLE_SCHEMA = @schema';
    }

    const result = await request.query(`
        SELECT TABLE_SCHEMA AS schemaName, TABLE_NAME AS tableName
        FROM ${source}
        WHERE TABLE_TYPE = 'BASE TABLE'${whereClause}
        ORDER BY TABLE_SCHEMA, TABLE_NAME
    `);

    return result.recordset.map((row: any) => ({
        name: String(row.tableName),
        schema: String(row.schemaName),
        type: 'table' as const
    }));
}

export async function fetchViewObjects(
    cfg: NamedSqlConfig,
    database?: string,
    schema?: string
): Promise<DatabaseObjectInfo[]> {
    const pool = await getOrCreatePool(cfg);
    const source = database
        ? `${quoteDatabaseName(database)}.INFORMATION_SCHEMA.VIEWS`
        : 'INFORMATION_SCHEMA.VIEWS';
    const request = pool.request();
    let whereClause = '';

    if (schema) {
        request.input('schema', sql.NVarChar, schema);
        whereClause = ' AND TABLE_SCHEMA = @schema';
    }

    const result = await request.query(`
        SELECT TABLE_SCHEMA AS schemaName, TABLE_NAME AS tableName
        FROM ${source}
        WHERE TABLE_TYPE = 'VIEW'${whereClause}
        ORDER BY TABLE_SCHEMA, TABLE_NAME
    `);

    return result.recordset.map((row: any) => ({
        name: String(row.tableName),
        schema: String(row.schemaName),
        type: 'view' as const
    }));
}

export async function fetchRoutineObjects(
    cfg: NamedSqlConfig,
    database: string | undefined,
    schema: string | undefined,
    kind: 'procedure' | 'function'
): Promise<DatabaseRoutineInfo[]> {
    const pool = await getOrCreatePool(cfg);
    const source = database
        ? `${quoteDatabaseName(database)}.sys.objects`
        : 'sys.objects';
    const schemaSource = database
        ? `${quoteDatabaseName(database)}.sys.schemas`
        : 'sys.schemas';
    const types = kind === 'procedure'
        ? "('P')"
        : "('FN','IF','TF','FS','FT')";
    const request = pool.request();
    let whereClause = '';

    if (schema) {
        request.input('schema', sql.NVarChar, schema);
        whereClause = ' AND s.name = @schema';
    }

    const result = await request.query(`
        SELECT s.name AS schemaName, o.name AS objectName
        FROM ${source} o
        INNER JOIN ${schemaSource} s
            ON o.schema_id = s.schema_id
        WHERE o.is_ms_shipped = 0
          AND o.type IN ${types}${whereClause}
        ORDER BY s.name, o.name
    `);

    return result.recordset.map((row: any) => ({
        name: String(row.objectName),
        schema: String(row.schemaName),
        type: kind
    }));
}

export async function fetchPrimaryKeyObjects(
    cfg: NamedSqlConfig,
    tableName: string,
    schema?: string
): Promise<DatabasePrimaryKeyInfo[]> {
    const { schema: resolvedSchema, table } = resolveTableName(tableName, schema);
    const pool = await getOrCreatePool(cfg);

    const result = await pool.request()
        .input('schema', sql.NVarChar, resolvedSchema)
        .input('table', sql.NVarChar, table)
        .query(`
            SELECT
                tc.name AS ConstraintName,
                kcu.COLUMN_NAME AS ColumnName
            FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
            INNER JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu
                ON tc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME
               AND tc.TABLE_SCHEMA = kcu.TABLE_SCHEMA
               AND tc.TABLE_NAME = kcu.TABLE_NAME
            WHERE tc.CONSTRAINT_TYPE = 'PRIMARY KEY'
              AND tc.TABLE_SCHEMA = @schema
              AND tc.TABLE_NAME = @table
            ORDER BY tc.name, kcu.ORDINAL_POSITION
        `);

    const groups = new Map<string, string[]>();

    for (const row of result.recordset as any[]) {
        const name = String(row.ConstraintName);
        const columns = groups.get(name) ?? [];
        columns.push(String(row.ColumnName));
        groups.set(name, columns);
    }

    return Array.from(groups, ([name, columns]) => ({ name, columns }));
}

export async function fetchForeignKeyObjects(
    cfg: NamedSqlConfig,
    tableName: string,
    schema?: string
): Promise<DatabaseForeignKeyInfo[]> {
    const { schema: resolvedSchema, table } = resolveTableName(tableName, schema);
    const pool = await getOrCreatePool(cfg);

    const result = await pool.request()
        .input('schema', sql.NVarChar, resolvedSchema)
        .input('table', sql.NVarChar, table)
        .query(`
            SELECT
                fk.name AS ConstraintName,
                pc.name AS ColumnName,
                fkc.constraint_column_id AS ColumnOrdinal,
                psr.name AS ReferencedSchemaName,
                ptr.name AS ReferencedTableName,
                pcr.name AS ReferencedColumnName
            FROM sys.foreign_keys fk
            INNER JOIN sys.tables pt
                ON fk.parent_object_id = pt.object_id
            INNER JOIN sys.schemas ps
                ON pt.schema_id = ps.schema_id
            INNER JOIN sys.foreign_key_columns fkc
                ON fk.object_id = fkc.constraint_object_id
            INNER JOIN sys.columns pc
                ON fkc.parent_object_id = pc.object_id
               AND fkc.parent_column_id = pc.column_id
            INNER JOIN sys.tables ptr
                ON fk.referenced_object_id = ptr.object_id
            INNER JOIN sys.schemas psr
                ON ptr.schema_id = psr.schema_id
            INNER JOIN sys.columns pcr
                ON fkc.referenced_object_id = pcr.object_id
               AND fkc.referenced_column_id = pcr.column_id
            WHERE ps.name = @schema
              AND pt.name = @table
            ORDER BY fk.name, fkc.constraint_column_id
        `);

    const groups = new Map<string, DatabaseForeignKeyInfo>();

    for (const row of result.recordset as any[]) {
        const name = String(row.ConstraintName);
        const group = groups.get(name) ?? {
            name,
            columns: [],
            referencedSchema: String(row.ReferencedSchemaName),
            referencedTable: String(row.ReferencedTableName),
            referencedColumns: []
        };

        group.columns.push(String(row.ColumnName));
        group.referencedColumns.push(String(row.ReferencedColumnName));
        groups.set(name, group);
    }

    return Array.from(groups.values());
}

export async function fetchIndexObjects(
    cfg: NamedSqlConfig,
    tableName: string,
    schema?: string
): Promise<DatabaseIndexInfo[]> {
    const { schema: resolvedSchema, table } = resolveTableName(tableName, schema);
    const pool = await getOrCreatePool(cfg);

    const result = await pool.request()
        .input('schema', sql.NVarChar, resolvedSchema)
        .input('table', sql.NVarChar, table)
        .query(`
            SELECT
                i.name AS IndexName,
                i.is_unique AS IsUnique,
                i.is_primary_key AS IsPrimary,
                ic.key_ordinal AS KeyOrdinal,
                c.name AS ColumnName
            FROM sys.indexes i
            INNER JOIN sys.tables t
                ON i.object_id = t.object_id
            INNER JOIN sys.schemas s
                ON t.schema_id = s.schema_id
            LEFT JOIN sys.index_columns ic
                ON i.object_id = ic.object_id
               AND i.index_id = ic.index_id
               AND ic.is_included_column = 0
            LEFT JOIN sys.columns c
                ON ic.object_id = c.object_id
               AND ic.column_id = c.column_id
            WHERE s.name = @schema
              AND t.name = @table
              AND i.type > 0
            ORDER BY i.name, ic.key_ordinal, ic.index_column_id
        `);

    const groups = new Map<string, DatabaseIndexInfo>();

    for (const row of result.recordset as any[]) {
        const name = String(row.IndexName);
        const group = groups.get(name) ?? {
            name,
            columns: [],
            isUnique: Boolean(row.IsUnique),
            isPrimary: Boolean(row.IsPrimary)
        };

        if (row.ColumnName !== null && row.ColumnName !== undefined) {
            group.columns.push(String(row.ColumnName));
        }

        groups.set(name, group);
    }

    return Array.from(groups.values());
}

export async function fetchFunctionDefinition(
    cfg: NamedSqlConfig,
    functionName: string
): Promise<string | null> {
    const pool = await getOrCreatePool(cfg);
    const parts = functionName.split('.');
    const schema = parts.length > 1
        ? parts[0].replace(/[\[\]]/g, '')
        : 'dbo';
    const name = parts[parts.length - 1].replace(/[\[\]]/g, '');

    const result = await pool.request()
        .input('schema', sql.NVarChar, schema)
        .input('name', sql.NVarChar, name)
        .query(`
            SELECT m.definition
            FROM sys.objects o
            INNER JOIN sys.schemas s
                ON o.schema_id = s.schema_id
            LEFT JOIN sys.sql_modules m
                ON o.object_id = m.object_id
            WHERE s.name = @schema
              AND o.name = @name
              AND o.type IN ('FN','IF','TF','FS','FT')
        `);

    return result.recordset[0]?.definition ?? null;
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
    CASE
        WHEN c.max_length = -1 THEN NULL
        WHEN t.name IN ('nchar', 'nvarchar') THEN c.max_length / 2
        ELSE c.max_length
    END AS maxLength,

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