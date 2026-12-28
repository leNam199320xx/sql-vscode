import * as sql from 'mssql';

import type { NamedSqlConfig } from './types';
import { getOrCreatePool } from './connectionPool';

/**
 * Câu T-SQL đọc catalog và trả về một dòng, cột CreateTableScript chứa
 * lệnh CREATE TABLE. Schema và table được truyền bằng tham số.
 */
const CREATE_TABLE_SCRIPT_SQL = `
DECLARE @obj INT = OBJECT_ID(QUOTENAME(@schema) + N'.' + QUOTENAME(@table));

DECLARE @cols NVARCHAR(MAX) = (
    SELECT STRING_AGG(CAST(x.line AS NVARCHAR(MAX)), N',' + CHAR(13) + CHAR(10)) WITHIN GROUP (ORDER BY x.ord)
    FROM (
        SELECT
            c.column_id AS ord,
            N'    ' + QUOTENAME(c.name) + N' ' + TYPE_NAME(c.user_type_id)
            + CASE
                WHEN TYPE_NAME(c.user_type_id) IN (N'varchar', N'char', N'varbinary', N'binary')
                    THEN N'(' + CASE WHEN c.max_length = -1 THEN N'MAX' ELSE CAST(c.max_length AS NVARCHAR(10)) END + N')'
                WHEN TYPE_NAME(c.user_type_id) IN (N'nvarchar', N'nchar')
                    THEN N'(' + CASE WHEN c.max_length = -1 THEN N'MAX' ELSE CAST(c.max_length / 2 AS NVARCHAR(10)) END + N')'
                WHEN TYPE_NAME(c.user_type_id) IN (N'decimal', N'numeric')
                    THEN N'(' + CAST(c.precision AS NVARCHAR(10)) + N', ' + CAST(c.scale AS NVARCHAR(10)) + N')'
                WHEN TYPE_NAME(c.user_type_id) IN (N'datetime2', N'datetimeoffset', N'time')
                    THEN N'(' + CAST(c.scale AS NVARCHAR(10)) + N')'
                ELSE N''
              END
            + CASE WHEN c.is_identity = 1
                THEN N' IDENTITY(' + CAST(ic.seed_value AS NVARCHAR(30)) + N', ' + CAST(ic.increment_value AS NVARCHAR(30)) + N')'
                ELSE N'' END
            + CASE WHEN c.is_nullable = 1 THEN N' NULL' ELSE N' NOT NULL' END
            + CASE WHEN dc.definition IS NOT NULL THEN N' DEFAULT ' + dc.definition ELSE N'' END AS line
        FROM sys.columns c
        LEFT JOIN sys.identity_columns ic ON ic.object_id = c.object_id AND ic.column_id = c.column_id
        LEFT JOIN sys.default_constraints dc ON dc.parent_object_id = c.object_id AND dc.parent_column_id = c.column_id
        WHERE c.object_id = @obj AND c.is_computed = 0
    ) AS x
);

DECLARE @pk NVARCHAR(MAX) = (
    SELECT N'    CONSTRAINT ' + QUOTENAME(kc.name) + N' PRIMARY KEY '
        + CASE WHEN i.type_desc = N'CLUSTERED' THEN N'CLUSTERED' ELSE N'NONCLUSTERED' END
        + N' (' + STRING_AGG(CAST(QUOTENAME(col.name) + CASE WHEN ixc.is_descending_key = 1 THEN N' DESC' ELSE N' ASC' END AS NVARCHAR(MAX)), N', ')
            WITHIN GROUP (ORDER BY ixc.key_ordinal) + N')'
    FROM sys.key_constraints kc
    JOIN sys.indexes i ON i.object_id = kc.parent_object_id AND i.index_id = kc.unique_index_id
    JOIN sys.index_columns ixc ON ixc.object_id = i.object_id AND ixc.index_id = i.index_id AND ixc.key_ordinal > 0
    JOIN sys.columns col ON col.object_id = ixc.object_id AND col.column_id = ixc.column_id
    WHERE kc.parent_object_id = @obj AND kc.type = N'PK'
    GROUP BY kc.name, i.type_desc
);

SELECT
    N'CREATE TABLE ' + QUOTENAME(@schema) + N'.' + QUOTENAME(@table) + N' (' + CHAR(13) + CHAR(10)
    + @cols
    + CASE WHEN @pk IS NULL THEN N'' ELSE N',' + CHAR(13) + CHAR(10) + @pk END
    + CHAR(13) + CHAR(10) + N');' AS CreateTableScript;
`;

/**
 * Lấy lệnh CREATE TABLE của một bảng từ server (chỉ đọc catalog).
 */
export async function getCreateTableScript(
    cfg: NamedSqlConfig,
    schemaName: string,
    tableName: string
): Promise<string> {
    const pool = await getOrCreatePool(cfg);

    const request = pool.request();
    request.input('schema', sql.NVarChar(128), schemaName);
    request.input('table', sql.NVarChar(128), tableName);

    const result = await request.query(CREATE_TABLE_SCRIPT_SQL);
    const script = result.recordset[0]?.CreateTableScript;

    if (typeof script !== 'string' || script.length === 0) {
        throw new Error(`Không tìm thấy bảng [${schemaName}].[${tableName}].`);
    }

    return script;
}
