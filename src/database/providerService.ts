import type { IDatabaseProvider } from './providers/contracts/IDatabaseProvider';
import type {
    DatabaseBatchResult,
    DatabaseColumnInfo,
    DatabaseForeignKey,
    DatabaseIndexInfo,
    DatabasePrimaryKey,
    DatabaseProviderType,
    DatabaseQueryParameter,
    DatabaseQueryResult,
    DatabaseRoutineInfo,
    DatabaseTableInfo,
    DatabaseViewInfo,
    QualifiedObjectName
} from './providers/contracts/providerTypes';
import type { ITransaction } from './providers/contracts/ITransaction';
import type { CrudOptions, CrudResult } from './providers/contracts/ICrudProvider';
import type { NamedSqlConfig } from './types';
import type { QueryControl } from './query/queryHelpers';
import type { ColumnSchema, PaginatedQueryResult, SqlStreamResult } from './types';

import { createProvider, getRegisteredProviderTypes } from './providers/ProviderFactory';
import {
    isNonMssqlProvider,
    resolveProviderType,
    toProviderConfig
} from './providerAdapters';

import {
    fetchDatabaseList as legacyFetchDatabaseList
} from './metadataService';

const providerCache = new Map<string, IDatabaseProvider>();

/**
 * Lấy hoặc tạo provider instance cho một connection config.
 * Provider được cache theo connection key để tái sử dụng kết nối.
 */
function getProviderForConfig(
    cfg: NamedSqlConfig
): IDatabaseProvider | null {
    if (!isNonMssqlProvider(cfg)) {
        return null;
    }

    const key = `${resolveProviderType(cfg)}:${cfg.database ?? ''}:${cfg.server ?? ''}:${cfg.port ?? 0}:${cfg.user ?? ''}`;

    let provider = providerCache.get(key);

    if (!provider) {
        const providerConfig = toProviderConfig(cfg);
        provider = createProvider(providerConfig as any);
        providerCache.set(key, provider);
    }

    return provider;
}

/**
 * Giải ngụ cấu hình tên bảng thành QualifiedObjectName.
 */
function toQualifiedObjectName(
    tableName: string,
    schema?: string
): QualifiedObjectName {
    const parts = tableName.trim().split('.');

    if (parts.length === 3) {
        return {
            database: parts[0].replace(/[\[\]]/g, ''),
            schema: parts[1].replace(/[\[\]]/g, ''),
            name: parts[2].replace(/[\[\]]/g, '')
        };
    }

    if (parts.length === 2) {
        return {
            schema: parts[0].replace(/[\[\]]/g, ''),
            name: parts[1].replace(/[\[\]]/g, '')
        };
    }

    return {
        schema,
        name: parts[0].replace(/[\[\]]/g, '')
    };
}

/**
 * Chuyển đổi DatabaseColumnInfo[] sang ColumnSchema[] (định dạng cũ).
 */
function toColumnSchemaArray(
    columns: DatabaseColumnInfo[]
): ColumnSchema[] {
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

// ============================================================
// METADATA DISPATCH
// ============================================================

/**
 * Lấy danh sách database. Nếu provider non-MSSQL, dùng provider.
 * Nếu MSSQL, dùng hàm legacy.
 */
export async function providerFetchDatabaseList(
    cfg: NamedSqlConfig
): Promise<string[]> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        return provider.getDatabases();
    }

    return legacyFetchDatabaseList(cfg);
}

export async function providerFetchSchemaList(
    cfg: NamedSqlConfig,
    database?: string
): Promise<string[]> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        return provider.getSchemas(database);
    }

    const { fetchSchemaList } = await import('./metadataService.js');
    return fetchSchemaList(cfg, database);
}

export async function providerFetchTableList(
    cfg: NamedSqlConfig
): Promise<string[]> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        const tables = await provider.getTables();
        return tables.map(t => `${t.schema ?? ''}.${t.name}`);
    }

    const { fetchTableList } = await import('./metadataService.js');
    return fetchTableList(cfg);
}

export async function providerFetchTableListInDatabase(
    cfg: NamedSqlConfig,
    database: string
): Promise<string[]> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        const tables = await provider.getTables(database);
        return tables.map(t => `${t.schema ?? ''}.${t.name}`);
    }

    const { fetchTableListInDatabase } = await import('./metadataService.js');
    return fetchTableListInDatabase(cfg, database);
}

export async function providerFetchViewList(
    cfg: NamedSqlConfig
): Promise<string[]> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        const views = await provider.getViews();
        return views.map(v => `${v.schema ?? ''}.${v.name}`);
    }

    const { fetchViewList } = await import('./metadataService.js');
    return fetchViewList(cfg);
}

export async function providerFetchStoredProcedureList(
    cfg: NamedSqlConfig
): Promise<string[]> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        const procs = await provider.getStoredProcedures();
        return procs.map(p => `${p.schema ?? ''}.${p.name}`);
    }

    const { fetchStoredProcedureList } = await import('./metadataService.js');
    return fetchStoredProcedureList(cfg);
}

export async function providerFetchPrimaryKeys(
    cfg: NamedSqlConfig,
    tableName: string
): Promise<string[]> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        const { schema, name } = toQualifiedObjectName(tableName);
        const pks = await provider.getPrimaryKeys(name, schema);
        return pks.flatMap(pk => pk.columns);
    }

    const { fetchPrimaryKeys } = await import('./metadataService.js');
    return fetchPrimaryKeys(cfg, tableName);
}

export async function providerFetchTableSchema(
    cfg: NamedSqlConfig,
    tableName: string
): Promise<ColumnSchema[]> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        const { schema, name } = toQualifiedObjectName(tableName);
        const columns = await provider.getColumns(name, schema);
        return toColumnSchemaArray(columns);
    }

    const { fetchTableSchema } = await import('./metadataService.js');
    return fetchTableSchema(cfg, tableName);
}

export async function providerFetchForeignKeys(
    cfg: NamedSqlConfig,
    tableName: string,
    schema?: string
): Promise<DatabaseForeignKey[]> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        const { schema: resolvedSchema, name } = toQualifiedObjectName(tableName, schema);
        return provider.getForeignKeys(name, resolvedSchema);
    }

    const { fetchForeignKeyObjects } = await import('./metadataService.js');
    return fetchForeignKeyObjects(cfg, tableName, schema);
}

export async function providerFetchIndexObjects(
    cfg: NamedSqlConfig,
    tableName: string,
    schema?: string
): Promise<DatabaseIndexInfo[]> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        const { schema: resolvedSchema, name } = toQualifiedObjectName(tableName, schema);
        return provider.getIndexes(name, resolvedSchema);
    }

    const { fetchIndexObjects } = await import('./metadataService.js');
    return fetchIndexObjects(cfg, tableName, schema);
}

export async function providerFetchViewDefinition(
    cfg: NamedSqlConfig,
    viewName: string
): Promise<string | null> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        const { schema, name } = toQualifiedObjectName(viewName);
        return provider.getObjectDefinition('view', name, schema);
    }

    const { fetchViewDefinition } = await import('./metadataService.js');
    return fetchViewDefinition(cfg, viewName);
}

export async function providerFetchStoredProcedureDefinition(
    cfg: NamedSqlConfig,
    procedureName: string
): Promise<string | null> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        const { schema, name } = toQualifiedObjectName(procedureName);
        return provider.getObjectDefinition('procedure', name, schema);
    }

    const { fetchStoredProcedureDefinition } = await import('./metadataService.js');
    return fetchStoredProcedureDefinition(cfg, procedureName);
}

export async function providerFetchFunctionDefinition(
    cfg: NamedSqlConfig,
    functionName: string
): Promise<string | null> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        const { schema, name } = toQualifiedObjectName(functionName);
        return provider.getObjectDefinition('function', name, schema);
    }

    const { fetchFunctionDefinition } = await import('./metadataService.js');
    return fetchFunctionDefinition(cfg, functionName);
}

export async function providerFetchStoredProcedureTableList(
    cfg: NamedSqlConfig,
    procedureName: string
): Promise<string[]> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        const { schema, name } = toQualifiedObjectName(procedureName);
        const definition = await provider.getObjectDefinition(
            'procedure',
            name,
            schema
        );

        if (!definition) {
            return [];
        }

        const tableNames = new Set<string>();
        const regex = /\b(?:FROM|JOIN|INTO|UPDATE\s+TABLE)\s+(?:\[?([\w]+)\]?\.?)?\[?([\w]+)\]?/gi;

        let match;

        while ((match = regex.exec(definition)) !== null) {
            const schemaPart = match[1];
            const tablePart = match[2];

            if (tablePart && !/^(SELECT|WHERE|AND|OR|ON|SET|GROUP|ORDER|HAVING|INNER|LEFT|RIGHT|CROSS|OUTER|APPLY|VALUES)$/i.test(tablePart)) {
                tableNames.add(tablePart);
            }
        }

        return Array.from(tableNames).sort();
    }

    const { fetchStoredProcedureTableList } = await import('./metadataService.js');
    return fetchStoredProcedureTableList(cfg, procedureName);
}

// ============================================================
// TABLE DATA DISPATCH
// ============================================================

/**
 * Đọc dữ liệu bảng với hỗ trợ cache (giữ nguyên cơ chế cache cũ).
 */
export async function providerFetchTableData(
    cfg: NamedSqlConfig,
    tableName: string,
    bypassCache = false,
    filter?: { column: string; value: unknown }
): Promise<{
    rows: any[];
    fromCache: boolean;
    timestamp: number;
}> {
    const now = Date.now();

    if (!bypassCache && !filter) {
        const { getCachedTableData, setCachedTableData } = await import('./queryCache.js');
        const cached = getCachedTableData<any[]>(cfg, tableName, now);

        if (cached) {
            return {
                rows: cached.data,
                fromCache: true,
                timestamp: cached.timestamp
            };
        }
    }

    const provider = getProviderForConfig(cfg);

    let rows: any[];
    let columns: string[];

    if (provider) {
        const { schema, name } = toQualifiedObjectName(tableName);
        const safeSchema = schema ?? 'dbo';
        const limit = 200;
        const offset = 0;
        const pagination = provider.capabilities.returningClause
            ? ''
            : provider.capabilities.multipleResultSets ? '' : '';

        const dialect = provider as unknown as { dialect?: { paginationClause?: (limit: number, offset: number) => string } };

        const query = filter
            ? `SELECT * FROM ${safeSchema}.${name} WHERE ${filter.column} = @p1`
            : `SELECT * FROM ${safeSchema}.${name} ORDER BY (SELECT NULL) OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY`;

        const params: DatabaseQueryParameter[] = filter
            ? [{ name: 'p1', value: filter.value }]
            : [];

        const result = await provider.execute(query, params);
        rows = result.rows;
        columns = result.columns;
    } else {
        const { fetchTableData: legacyFetchTableData } = await import('./tableDataService.js');
        return legacyFetchTableData(cfg, tableName, bypassCache, filter);
    }

    const { setCachedTableData } = await import('./queryCache.js');

    if (!filter) {
        setCachedTableData(cfg, tableName, rows, now);
    }

    return {
        rows,
        fromCache: false,
        timestamp: now
    };
}

// ============================================================
// CRUD DISPATCH
// ============================================================

export async function providerInsertTableRow(
    cfg: NamedSqlConfig,
    tableName: string,
    rowValues: Record<string, any>,
    schemas: ColumnSchema[]
): Promise<number> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        const { schema, name } = toQualifiedObjectName(tableName);
        const data: Record<string, unknown> = {};

        for (const [key, value] of Object.entries(rowValues)) {
            if (value === undefined) {
                continue;
            }
            data[key] = value;
        }

        const result = await provider.insert(
            { schema, name },
            data
        );

        return result.rowsAffected;
    }

    const { insertTableRow } = await import('./crudService.js');
    return insertTableRow(cfg, tableName, rowValues, schemas);
}

export async function providerUpdateTableRow(
    cfg: NamedSqlConfig,
    tableName: string,
    originalRow: Record<string, any>,
    updatedValues: Record<string, any>,
    primaryKeys: string[]
): Promise<number> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        const { schema, name } = toQualifiedObjectName(tableName);
        const data: Record<string, unknown> = {};
        const where: Record<string, unknown> = {};

        for (const [key, value] of Object.entries(updatedValues)) {
            data[key] = value;
        }

        const pkCols = primaryKeys.length > 0 ? primaryKeys : Object.keys(originalRow);

        for (const col of pkCols) {
            where[col] = originalRow[col];
        }

        const result = await provider.update(
            { schema, name },
            data,
            where
        );

        return result.rowsAffected;
    }

    const { updateTableRow } = await import('./crudService.js');
    return updateTableRow(cfg, tableName, originalRow, updatedValues, primaryKeys);
}

export async function providerDeleteTableRow(
    cfg: NamedSqlConfig,
    tableName: string,
    originalRow: Record<string, any>,
    primaryKeys: string[]
): Promise<number> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        const { schema, name } = toQualifiedObjectName(tableName);
        const where: Record<string, unknown> = {};

        const pkCols = primaryKeys.length > 0 ? primaryKeys : Object.keys(originalRow);

        for (const col of pkCols) {
            where[col] = originalRow[col];
        }

        const result = await provider.delete(
            { schema, name },
            where
        );

        return result.rowsAffected;
    }

    const { deleteTableRow } = await import('./crudService.js');
    return deleteTableRow(cfg, tableName, originalRow, primaryKeys);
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

export async function providerSaveTableChanges(
    cfg: NamedSqlConfig,
    tableName: string,
    changes: TableChanges,
    schemas: ColumnSchema[],
    primaryKeys: string[]
): Promise<TableSaveResult> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        const creates = Array.isArray(changes.creates) ? changes.creates : [];
        const edits = Array.isArray(changes.edits) ? changes.edits : [];
        const deletes = Array.isArray(changes.deletes) ? changes.deletes : [];

        const summary: TableSaveResult = { inserted: 0, updated: 0, deleted: 0 };

        if (creates.length === 0 && edits.length === 0 && deletes.length === 0) {
            return summary;
        }

        const { schema, name } = toQualifiedObjectName(tableName);
        const tableRef = { schema, name };

        const transaction = await provider.beginTransaction();

        try {
            for (const row of creates) {
                const data: Record<string, unknown> = {};
                for (const [key, value] of Object.entries(row)) {
                    if (value !== undefined) {
                        data[key] = value;
                    }
                }
                const result = await provider.insert(tableRef, data);
                summary.inserted += result.rowsAffected;
            }

            for (const item of edits) {
                if (!item || !item.originalRow || !item.updatedValues) {
                    throw new Error('Dữ liệu UPDATE không hợp lệ.');
                }

                const data: Record<string, unknown> = {};
                for (const [key, value] of Object.entries(item.updatedValues)) {
                    data[key] = value;
                }

                const where: Record<string, unknown> = {};
                const pkCols = primaryKeys.length > 0 ? primaryKeys : Object.keys(item.originalRow);

                for (const col of pkCols) {
                    where[col] = item.originalRow[col];
                }

                const result = await provider.update(tableRef, data, where);
                summary.updated += result.rowsAffected;
            }

            for (const row of deletes) {
                const where: Record<string, unknown> = {};
                const pkCols = primaryKeys.length > 0 ? primaryKeys : Object.keys(row);

                for (const col of pkCols) {
                    where[col] = row[col];
                }

                const result = await provider.delete(tableRef, where);
                summary.deleted += result.rowsAffected;
            }

            await transaction.commit();

            const { invalidateTableCache } = await import('./queryCache.js');
            invalidateTableCache(cfg, tableName);

            return summary;
        } catch (error) {
            try {
                await transaction.rollback();
            } catch {
                // Bỏ qua lỗi rollback
            }
            throw error;
        }
    }

    const { saveTableChanges } = await import('./crudService.js');
    return saveTableChanges(cfg, tableName, changes, schemas, primaryKeys);
}

// ============================================================
// QUERY DISPATCH
// ============================================================

export async function providerExecuteCustomSql(
    cfg: NamedSqlConfig,
    rawQuery: string,
    page: number = 1,
    pageSize: number = 100,
    control?: QueryControl
): Promise<PaginatedQueryResult> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        const result = await provider.execute(rawQuery);

        return {
            rows: result.rows,
            columns: result.columns,
            rowsAffected: result.rowsAffected,
            isPaginated: false,
            page: 1,
            pageSize: result.rows.length,
            totalRows: result.rows.length
        };
    }

    const { executeCustomSql } = await import('./query/queryExecution.js');
    return executeCustomSql(cfg, rawQuery, page, pageSize, control as any);
}

export async function providerExecuteCustomSqlWithResultSets(
    cfg: NamedSqlConfig,
    rawQuery: string,
    page: number = 1,
    pageSize: number = 100,
    control?: QueryControl
): Promise<{
    resultSets: any[];
    resultSetCount: number;
    isMultiResult: boolean;
    rowsAffected: number[];
    isPaginated: boolean;
    page: number;
    pageSize: number;
    totalRows: number;
}> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        const batch = await provider.executeWithResultSets(rawQuery);

        return {
            resultSets: batch.resultSets.map((rs, index) => ({
                index,
                name: `Result ${index + 1}`,
                columns: rs.columns,
                rows: rs.rows,
                rowCount: rs.rows.length,
                sourceTable: undefined,
                primaryKeys: [],
                schema: [],
                canEdit: false,
                readOnlyReason: 'Chưa xác định metadata bảng nguồn.'
            })),
            resultSetCount: batch.resultSets.length,
            isMultiResult: batch.isMultiResult,
            rowsAffected: batch.rowsAffected,
            isPaginated: false,
            page: 1,
            pageSize: 0,
            totalRows: batch.resultSets.reduce((sum, rs) => sum + rs.rows.length, 0)
        };
    }

    const { executeCustomSqlWithResultSets } = await import('./query/multiResultExecution.js');
    return executeCustomSqlWithResultSets(cfg, rawQuery, page, pageSize, control as any);
}

// ============================================================
// CONNECTION DISPATCH
// ============================================================

export async function providerConnect(cfg: NamedSqlConfig): Promise<void> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        await provider.connect();
        return;
    }

    const { getOrCreatePool } = await import('./connectionPool.js');
    await getOrCreatePool(cfg);
}

export async function providerDisconnect(cfg: NamedSqlConfig): Promise<void> {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        await provider.disconnect();
        const key = `${resolveProviderType(cfg)}:${cfg.database ?? ''}:${cfg.server ?? ''}:${cfg.port ?? 0}:${cfg.user ?? ''}`;
        providerCache.delete(key);
        return;
    }

    const { closePool } = await import('./connectionPool.js');
    await closePool(cfg);
}

export async function providerCloseAllPools(): Promise<void> {
    for (const [key, provider] of providerCache.entries()) {
        try {
            await provider.disconnect();
        } catch {
            // Bỏ qua lỗi
        }
    }
    providerCache.clear();

    const { closeAllPools } = await import('./connectionPool.js');
    await closeAllPools();
}

export function providerIsPoolConnected(cfg: NamedSqlConfig): boolean {
    const provider = getProviderForConfig(cfg);

    if (provider) {
        const key = `${resolveProviderType(cfg)}:${cfg.database ?? ''}:${cfg.server ?? ''}:${cfg.port ?? 0}:${cfg.user ?? ''}`;
        return providerCache.has(key);
    }

    const { isPoolConnected } = require('./connectionPool');
    return isPoolConnected(cfg);
}

export function providerGetRegisteredProviderTypes(): DatabaseProviderType[] {
    return getRegisteredProviderTypes();
}

export { createProvider };
export type { IDatabaseProvider };
