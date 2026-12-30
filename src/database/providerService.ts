import type { IDatabaseProvider } from './providers/contracts/IDatabaseProvider';
import { DatabaseError } from './providers/contracts/providerTypes';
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
import type {
    CrudOptions,
    CrudStatementExecutor
} from './providers/contracts/ICrudProvider';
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
import { KeyedAsyncMutex } from './providers/common/AsyncMutex';

const providerCache = new Map<string, IDatabaseProvider>();
const providerTransactionMutex = new KeyedAsyncMutex();

function getProviderLockKey(cfg: NamedSqlConfig): string {
    return [
        resolveProviderType(cfg),
        cfg.database ?? '',
        cfg.server ?? '',
        cfg.port ?? 0,
        cfg.user ?? ''
    ].join(':');
}

function withProviderTransactionLock<T>(
    cfg: NamedSqlConfig,
    operation: () => Promise<T>
): Promise<T> {
    return providerTransactionMutex.runExclusive(
        getProviderLockKey(cfg),
        operation
    );
} type LockedProviderResult<T> =
    | {
        handled: true;
        value: T;
    }
    | {
        handled: false;
    };

/**
 * Lấy provider sau khi đã giữ mutex.
 * Tránh sử dụng provider instance cũ sau khi Disconnect.
 */
async function withLockedProvider<T>(
    cfg: NamedSqlConfig,
    operation: (provider: IDatabaseProvider) => Promise<T>
): Promise<LockedProviderResult<T>> {
    return withProviderTransactionLock(cfg, async () => {
        const provider = getProviderForConfig(cfg);

        if (!provider) {
            return { handled: false };
        }

        // Provider instances are cached before they are necessarily connected.
        // Ensure the underlying connection is active before metadata/query operations.
        // Each provider's connect() implementation is idempotent.
        await provider.connect();

        const value = await operation(provider);

        return {
            handled: true,
            value
        };
    });
}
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

async function lockProviderForConfig<T>(
    cfg: NamedSqlConfig,
    tableName: string,
    fn: (
        provider: IDatabaseProvider,
        table: QualifiedObjectName
    ) => Promise<T>
): Promise<T | undefined> {
    const locked = await withLockedProvider(
        cfg,
        async provider => {
            const table = toQualifiedObjectName(tableName);

            return fn(provider, table);
        }
    );

    if (locked.handled) {
        return locked.value;
    }

    return undefined;
}

/**
 * Tách tên database object có hỗ trợ:
 * - dbo.Users
 * - [dbo].[Users]
 * - [dbo].[Order.Detail]
 * - "sales"."Order.Detail"
 * - `my-db`.`Order.Detail`
 * - database.schema.table
 *
 * Hỗ trợ escape:
 * - ]] trong SQL Server bracket identifier
 * - "" trong double-quoted identifier
 * - `` trong MySQL backtick identifier
 */
function parseQualifiedIdentifier(input: string): string[] {
    const value = input?.trim();

    if (!value) {
        throw new Error('Tên database object không được để trống.');
    }

    const parts: string[] = [];
    let current = '';
    let quote: '[' | '"' | '`' | null = null;
    let segmentQuoted = false;

    for (let i = 0; i < value.length; i++) {
        const char = value[i];

        // Đang ở trong identifier được quote.
        if (quote !== null) {
            const closingChar = quote === '[' ? ']' : quote;

            if (char === closingChar) {
                // Escape ký tự đóng:
                // ]] hoặc "" hoặc ``
                if (value[i + 1] === closingChar) {
                    current += closingChar;
                    i++;
                    continue;
                }

                quote = null;
                continue;
            }

            current += char;
            continue;
        }

        // Bắt đầu identifier được quote.
        if (
            !segmentQuoted &&
            current.trim().length === 0 &&
            (char === '[' || char === '"' || char === '`')
        ) {
            quote = char as '[' | '"' | '`';
            segmentQuoted = true;
            continue;
        }

        // Dấu chấm chỉ phân cách khi nằm ngoài quote.
        if (char === '.') {
            const part = current.trim();

            if (!part) {
                throw new Error(
                    `Tên database object không hợp lệ: "${input}".`
                );
            }

            parts.push(part);
            current = '';
            segmentQuoted = false;
            continue;
        }

        // Không cho phép ký tự quote xuất hiện sai vị trí.
        if (char === '[' || char === ']' || char === '"' || char === '`') {
            throw new Error(
                `Identifier có dấu quote không hợp lệ: "${input}".`
            );
        }

        current += char;
    }

    if (quote !== null) {
        throw new Error(
            `Identifier chưa đóng dấu quote: "${input}".`
        );
    }

    const lastPart = current.trim();

    if (!lastPart) {
        throw new Error(
            `Tên database object không hợp lệ: "${input}".`
        );
    }

    parts.push(lastPart);

    if (parts.length > 3) {
        throw new Error(
            `Tên database object không được vượt quá 3 phần: "${input}".`
        );
    }

    return parts;
}

/**
 * Chuyển tên object thành QualifiedObjectName.
 *
 * Hỗ trợ:
 * table
 * schema.table
 * database.schema.table
 */
function toQualifiedObjectName(
    tableName: string,
    schema?: string
): QualifiedObjectName {
    const parts = parseQualifiedIdentifier(tableName);

    if (parts.length === 3) {
        return {
            database: parts[0],
            schema: parts[1],
            name: parts[2]
        };
    }

    if (parts.length === 2) {
        return {
            schema: parts[0],
            name: parts[1]
        };
    }

    return {
        schema,
        name: parts[0]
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
        isRowVersion: column.isRowVersion ?? false,
        maxLength: column.maxLength ?? null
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
    const locked = await withLockedProvider(
        cfg,
        provider => provider.getDatabases()
    );

    if (locked.handled) {
        return locked.value;
    }
    return legacyFetchDatabaseList(cfg);
}

export async function providerFetchSchemaList(
    cfg: NamedSqlConfig,
    database?: string
): Promise<string[]> {
    const locked = await withLockedProvider(
        cfg,
        provider => provider.getSchemas(database)
    );

    if (locked.handled) {
        return locked.value;
    }

    const { fetchSchemaList } = await import('./metadataService.js');
    return fetchSchemaList(cfg, database);
}

export async function providerFetchTableList(
    cfg: NamedSqlConfig
): Promise<string[]> {
    const locked = await withLockedProvider(
        cfg,
        provider => provider.getTables()
    );

    if (locked.handled) {
        return locked.value.map(t => `${t.schema ?? ''}.${t.name}`);
    }

    const { fetchTableList } = await import('./metadataService.js');
    return fetchTableList(cfg);
}

export async function providerFetchTableListInDatabase(
    cfg: NamedSqlConfig,
    database: string
): Promise<string[]> {
    const locked = await withLockedProvider(
        cfg,
        provider => provider.getTables(database)
    );

    if (locked.handled) {
        return locked.value.map(t => `${t.schema ?? ''}.${t.name}`);
    }

    const { fetchTableListInDatabase } = await import('./metadataService.js');
    return fetchTableListInDatabase(cfg, database);
}

export async function providerFetchViewList(
    cfg: NamedSqlConfig
): Promise<string[]> {
    const locked = await withLockedProvider(
        cfg,
        provider => provider.getViews()
    );

    if (locked.handled) {
        return locked.value.map(v => `${v.schema ?? ''}.${v.name}`);
    }

    const { fetchViewList } = await import('./metadataService.js');
    return fetchViewList(cfg);
}

export async function providerFetchStoredProcedureList(
    cfg: NamedSqlConfig
): Promise<string[]> {
    const locked = await withLockedProvider(
        cfg,
        async provider => {
            const procs = await provider.getStoredProcedures();
            return procs.map(p => `${p.schema ?? ''}.${p.name}`);
        }
    );

    if (locked.handled) {
        return locked.value;
    }

    const { fetchStoredProcedureList } = await import('./metadataService.js');
    return fetchStoredProcedureList(cfg);
}


export async function providerFetchPrimaryKeys(
    cfg: NamedSqlConfig,
    tableName: string
): Promise<string[]> {
    const result = await lockProviderForConfig(
        cfg,
        tableName,
        async (provider, table) => {
            const primaryKeys = await provider.getPrimaryKeys(
                table.name,
                table.schema
            );

            return primaryKeys.flatMap(pk => pk.columns);
        }
    );

    if (result !== undefined) {
        return result;
    }

    // SQL Server legacy
    const { fetchPrimaryKeys } = await import('./metadataService.js');

    return fetchPrimaryKeys(cfg, tableName);
}

export async function providerFetchTableSchema(
    cfg: NamedSqlConfig,
    tableName: string
): Promise<ColumnSchema[]> {
    const result = await lockProviderForConfig(
        cfg,
        tableName,
        async (provider, table) => {
            const columns = await provider.getColumns(
                table.name,
                table.schema
            );

            return toColumnSchemaArray(columns);
        }
    );

    if (result !== undefined) {
        return result;
    }

    const { fetchTableSchema } = await import('./metadataService.js');
    return fetchTableSchema(cfg, tableName);
}


export async function providerFetchForeignKeys(
    cfg: NamedSqlConfig,
    tableName: string,
    schema?: string
): Promise<DatabaseForeignKey[]> {
    const result = await lockProviderForConfig(
        cfg,
        tableName,
        async (provider, table) => {
            const resolvedSchema = table.schema ?? schema;

            return provider.getForeignKeys(
                table.name,
                resolvedSchema
            );
        }
    );

    if (result !== undefined) {
        return result;
    }

    // SQL Server legacy
    const { fetchForeignKeyObjects } = await import('./metadataService.js');

    return fetchForeignKeyObjects(cfg, tableName, schema);
}


export async function providerFetchIndexObjects(
    cfg: NamedSqlConfig,
    tableName: string,
    schema?: string
): Promise<DatabaseIndexInfo[]> {
    const result = await lockProviderForConfig(
        cfg,
        tableName,
        async (provider, table) => {
            const resolvedSchema = table.schema ?? schema;

            return provider.getIndexes(
                table.name,
                resolvedSchema
            );
        }
    );

    if (result !== undefined) {
        return result;
    }

    // SQL Server legacy
    const { fetchIndexObjects } = await import('./metadataService.js');

    return fetchIndexObjects(cfg, tableName, schema);
}

export async function providerFetchViewDefinition(
    cfg: NamedSqlConfig,
    viewName: string
): Promise<string | null> {
    const result = await lockProviderForConfig(
        cfg,
        viewName,
        async (provider, table) => {
            return provider.getObjectDefinition(
                'view',
                table.name,
                table.schema
            );
        }
    );

    if (result !== undefined) {
        return result;
    }

    const { fetchViewDefinition } = await import('./metadataService.js');
    return fetchViewDefinition(cfg, viewName);
}
export async function providerFetchStoredProcedureDefinition(
    cfg: NamedSqlConfig,
    procedureName: string
): Promise<string | null> {
    const result = await lockProviderForConfig(
        cfg,
        procedureName,
        async (provider, table) => {
            return provider.getObjectDefinition(
                'procedure',
                table.name,
                table.schema
            );
        }
    );

    if (result !== undefined) {
        return result;
    }

    const { fetchStoredProcedureDefinition } =
        await import('./metadataService.js');

    return fetchStoredProcedureDefinition(cfg, procedureName);
}

export async function providerFetchFunctionDefinition(
    cfg: NamedSqlConfig,
    functionName: string
): Promise<string | null> {
    const result = await lockProviderForConfig(
        cfg,
        functionName,
        async (provider, table) => {
            return provider.getObjectDefinition(
                'function',
                table.name,
                table.schema
            );
        }
    );

    if (result !== undefined) {
        return result;
    }

    const { fetchFunctionDefinition } =
        await import('./metadataService.js');

    return fetchFunctionDefinition(cfg, functionName);
}
export async function providerFetchStoredProcedureTableList(
    cfg: NamedSqlConfig,
    procedureName: string
): Promise<string[]> {
    const result = await lockProviderForConfig(
        cfg,
        procedureName,
        async (provider, table) => {
            const definition = await provider.getObjectDefinition(
                'procedure',
                table.name,
                table.schema
            );

            if (!definition) {
                return [];
            }

            const tables = new Set<string>();

            const patterns = [
                /\bFROM\s+((?:\[[^\]]+\]|"[^"]+"|`[^`]+`|\w+)(?:\s*\.\s*(?:\[[^\]]+\]|"[^"]+"|`[^`]+`|\w+))?)/gi,
                /\bJOIN\s+((?:\[[^\]]+\]|"[^"]+"|`[^`]+`|\w+)(?:\s*\.\s*(?:\[[^\]]+\]|"[^"]+"|`[^`]+`|\w+))?)/gi,
                /\bINTO\s+((?:\[[^\]]+\]|"[^"]+"|`[^`]+`|\w+)(?:\s*\.\s*(?:\[[^\]]+\]|"[^"]+"|`[^`]+`|\w+))?)/gi,
                /\bUPDATE\s+((?:\[[^\]]+\]|"[^"]+"|`[^`]+`|\w+)(?:\s*\.\s*(?:\[[^\]]+\]|"[^"]+"|`[^`]+`|\w+))?)/gi
            ];

            for (const pattern of patterns) {
                for (const match of definition.matchAll(pattern)) {
                    const name = match[1]?.trim();
                    if (name) {
                        tables.add(name);
                    }
                }
            }

            return [...tables];
        }
    );

    if (result !== undefined) {
        return result;
    }

    const { fetchStoredProcedureTableList } =
        await import('./metadataService.js');

    return fetchStoredProcedureTableList(cfg, procedureName);
}

// ============================================================
// TABLE DATA DISPATCH
// ============================================================

function quoteProviderIdentifier(
    providerType: DatabaseProviderType,
    identifier: string
): string {
    const value = identifier?.trim();

    if (!value) {
        throw new Error('Tên database identifier không được để trống.');
    }

    switch (providerType) {
        case 'mysql':
            return `\`${value.replace(/`/g, '``')}\``;

        case 'sqlite':
        case 'postgres':
            return `"${value.replace(/"/g, '""')}"`;

        default:
            throw new Error(
                `Provider không hỗ trợ quote identifier: ${providerType}`
            );
    }
}

function buildProviderTableReference(
    provider: IDatabaseProvider,
    table: QualifiedObjectName
): string {
    const qualifier = table.schema ?? table.database;

    if (!qualifier) {
        return quoteProviderIdentifier(
            provider.type,
            table.name
        );
    }

    return [
        quoteProviderIdentifier(provider.type, qualifier),
        quoteProviderIdentifier(provider.type, table.name)
    ].join('.');
}

/**
 * Đọc dữ liệu bảng với hỗ trợ cache (giữ nguyên cơ chế cache cũ).
 */
export async function providerFetchTableData(
    cfg: NamedSqlConfig,
    tableName: string,
    bypassCache = false,
    filter?: { column: string; value: unknown }
): Promise<{ rows: any[]; fromCache: boolean; timestamp: number }> {
    const now = Date.now();

    // Kiểm tra cache
    if (!bypassCache && !filter) {
        const { getCachedTableData } = await import('./queryCache.js');
        const cached = getCachedTableData<any[]>(cfg, tableName, now);

        if (cached) {
            return {
                rows: cached.data,
                fromCache: true,
                timestamp: cached.timestamp
            };
        }
    }

    // Thực thi thông qua provider
    const rows = await lockProviderForConfig(
        cfg,
        tableName,
        async (provider, table) => {
            const tableReference = buildProviderTableReference(
                provider,
                table
            );

            const limit = 200;
            const offset = 0;

            let query: string;
            let params: DatabaseQueryParameter[] = [];

            if (filter) {
                const columnName = filter.column?.trim();

                if (!columnName) {
                    throw new Error('Tên cột filter không hợp lệ.');
                }

                if (
                    columnName.includes('.') ||
                    columnName.includes(';') ||
                    columnName.includes('--') ||
                    columnName.includes('/*') ||
                    columnName.includes('*/')
                ) {
                    throw new Error('Tên cột filter không hợp lệ.');
                }

                const column = quoteProviderIdentifier(
                    provider.type,
                    columnName
                );

                let placeholder: string;

                switch (provider.type) {
                    case 'postgres':
                        placeholder = '$1';
                        break;

                    case 'mysql':
                    case 'sqlite':
                        placeholder = '?';
                        break;

                    default:
                        throw new Error(
                            `Provider không hỗ trợ filter: ${provider.type}.`
                        );
                }

                query = `SELECT * FROM ${tableReference} WHERE ${column} = ${placeholder} LIMIT ${limit}`;

                params = [
                    {
                        name: 'filterValue',
                        value: filter.value
                    }
                ];
            } else {
                switch (provider.type) {
                    case 'sqlite':
                    case 'mysql':
                        query = `SELECT * FROM ${tableReference} LIMIT ? OFFSET ?`;

                        params = [
                            { name: 'limit', value: limit },
                            { name: 'offset', value: offset }
                        ];
                        break;

                    case 'postgres':
                        query = `SELECT * FROM ${tableReference} LIMIT $1 OFFSET $2`;

                        params = [
                            { name: 'limit', value: limit },
                            { name: 'offset', value: offset }
                        ];
                        break;

                    default:
                        throw new Error(
                            `Provider không hỗ trợ pagination: ${provider.type}`
                        );
                }
            }

            const queryResult = await provider.execute(query, params);

            return queryResult.rows ?? [];
        }
    );

    // SQL Server sử dụng implementation cũ
    if (rows === undefined) {
        const { fetchTableData } = await import('./tableDataService.js');

        return fetchTableData(
            cfg,
            tableName,
            bypassCache,
            filter
        );
    }

    // Cập nhật cache nếu không có filter
    if (!filter) {
        const { setCachedTableData } = await import('./queryCache.js');

        setCachedTableData(
            cfg,
            tableName,
            rows,
            now
        );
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
    const result = await lockProviderForConfig(
        cfg,
        tableName,
        async (provider, table) => {
            const data = Object.fromEntries(
                Object.entries(rowValues).filter(
                    ([, value]) => value !== undefined
                )
            );

            const insertResult = await provider.insert(
                {
                    schema: table.schema,
                    name: table.name
                },
                data
            );

            return insertResult.rowsAffected;
        }
    );

    if (result !== undefined) {
        if (result > 0) {
            const { invalidateTableCache } =
                await import('./queryCache.js');

            invalidateTableCache(cfg, tableName);
        }

        return result;
    }

    const { insertTableRow } = await import('./crudService.js');

    return insertTableRow(
        cfg,
        tableName,
        rowValues,
        schemas
    );
}
/**
 * Tạo điều kiện WHERE từ Primary Key.
 * Không cho phép UPDATE/DELETE nếu không có PK hợp lệ.
 */
function buildPrimaryKeyWhere(
    originalRow: Record<string, any>,
    primaryKeys: string[],
    operation: 'UPDATE' | 'DELETE'
): Record<string, unknown> {
    if (
        !originalRow ||
        typeof originalRow !== 'object' ||
        Array.isArray(originalRow)
    ) {
        throw new Error(
            `${operation} bị từ chối: dữ liệu dòng không hợp lệ.`
        );
    }

    const keys = [
        ...new Set(
            (Array.isArray(primaryKeys) ? primaryKeys : [])
                .filter(
                    (key): key is string =>
                        typeof key === 'string'
                )
                .map(key => key.trim())
                .filter(Boolean)
        )
    ];

    if (keys.length === 0) {
        throw new Error(
            `${operation} bị từ chối: không xác định được Primary Key.`
        );
    }

    const rowEntries = new Map<string, unknown>();

    for (const [column, value] of Object.entries(originalRow)) {
        const normalizedColumn = column.toLowerCase();

        if (rowEntries.has(normalizedColumn)) {
            throw new Error(
                `${operation} bị từ chối: tên cột "${column}" bị trùng.`
            );
        }

        rowEntries.set(normalizedColumn, value);
    }

    const where: Record<string, unknown> = {};

    for (const key of keys) {
        const normalizedKey = key.toLowerCase();

        if (!rowEntries.has(normalizedKey)) {
            throw new Error(
                `${operation} bị từ chối: thiếu giá trị Primary Key "${key}".`
            );
        }

        const value = rowEntries.get(normalizedKey);

        if (value === null || value === undefined) {
            throw new Error(
                `${operation} bị từ chối: thiếu giá trị Primary Key "${key}".`
            );
        }

        where[key] = value;
    }

    // Optimistic concurrency: giữ thêm các giá trị scalar của dòng gốc.
    // Nếu dòng đã bị người khác sửa, WHERE không còn khớp và thao tác bị từ chối.
    for (const [column, value] of Object.entries(originalRow)) {
        if (keys.some(key => key.toLowerCase() === column.toLowerCase())) {
            continue;
        }

        if (
            value === null ||
            typeof value === 'string' ||
            typeof value === 'number' ||
            typeof value === 'boolean' ||
            typeof value === 'bigint' ||
            value instanceof Date ||
            Buffer.isBuffer(value)
        ) {
            where[column] = value;
        }
    }

    return where;
}


export async function providerUpdateTableRow(
    cfg: NamedSqlConfig,
    tableName: string,
    originalRow: Record<string, any>,
    updatedValues: Record<string, any>,
    primaryKeys: string[]
): Promise<number> {
    if (
        !updatedValues ||
        typeof updatedValues !== 'object' ||
        Array.isArray(updatedValues)
    ) {
        throw new Error('Dữ liệu cập nhật không hợp lệ.');
    }

    const data = Object.fromEntries(
        Object.entries(updatedValues).filter(
            ([, value]) => value !== undefined
        )
    );

    if (Object.keys(data).length === 0) {
        return 0;
    }

    const where = buildPrimaryKeyWhere(
        originalRow,
        primaryKeys,
        'UPDATE'
    );

    const result = await lockProviderForConfig(
        cfg,
        tableName,
        async (provider, table) => {
            const updateResult = await provider.update(
                {
                    schema: table.schema,
                    name: table.name
                },
                data,
                where
            );

            return updateResult.rowsAffected;
        }
    );

    if (result !== undefined) {
        if (result > 0) {
            const { invalidateTableCache } =
                await import('./queryCache.js');

            invalidateTableCache(cfg, tableName);
        }

        return result;
    }

    const { updateTableRow } = await import('./crudService.js');

    return updateTableRow(
        cfg,
        tableName,
        originalRow,
        updatedValues,
        primaryKeys
    );
}
export async function providerDeleteTableRow(
    cfg: NamedSqlConfig,
    tableName: string,
    originalRow: Record<string, any>,
    primaryKeys: string[]
): Promise<number> {
    const where = buildPrimaryKeyWhere(
        originalRow,
        primaryKeys,
        'DELETE'
    );

    const result = await lockProviderForConfig(
        cfg,
        tableName,
        async (provider, table) => {
            const deleteResult = await provider.delete(
                {
                    schema: table.schema,
                    name: table.name
                },
                where
            );

            return deleteResult.rowsAffected;
        }
    );

    if (result !== undefined) {
        if (result > 0) {
            const { invalidateTableCache } =
                await import('./queryCache.js');

            invalidateTableCache(cfg, tableName);
        }

        return result;
    }

    const { deleteTableRow } = await import('./crudService.js');

    return deleteTableRow(
        cfg,
        tableName,
        originalRow,
        primaryKeys
    );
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

async function providerSaveTableChangesInternal(
    cfg: NamedSqlConfig,
    tableName: string,
    changes: TableChanges,
    schemas: ColumnSchema[],
    primaryKeys: string[]
): Promise<TableSaveResult> {
    const provider = getProviderForConfig(cfg);

    // ==========================================
    // 1. SQL SERVER LEGACY
    // ==========================================

    if (!provider) {
        const { saveTableChanges } = await import('./crudService.js');

        return saveTableChanges(
            cfg,
            tableName,
            changes,
            schemas,
            primaryKeys
        );
    }

    // CRUD batch save bypasses withLockedProvider(), so it must establish
    // the provider connection before beginTransaction()/CRUD operations.
    await provider.connect();

    // ==========================================
    // 2. NORMALIZE CHANGES
    // ==========================================

    const creates = Array.isArray(changes?.creates)
        ? changes.creates
        : [];

    const edits = Array.isArray(changes?.edits)
        ? changes.edits
        : [];

    const deletes = Array.isArray(changes?.deletes)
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

    // ==========================================
    // 3. VALIDATE TABLE
    // ==========================================

    const { schema, name } = toQualifiedObjectName(tableName);

    if (!name) {
        throw new Error('Tên bảng không hợp lệ.');
    }

    const tableRef = { schema, name };

    // ==========================================
    // 4. VALIDATE INSERT
    // ==========================================

    for (const row of creates) {
        if (
            !row ||
            typeof row !== 'object' ||
            Array.isArray(row)
        ) {
            throw new Error('Dữ liệu INSERT không hợp lệ.');
        }
    }

    // ==========================================
    // 5. VALIDATE UPDATE
    // ==========================================

    for (const item of edits) {
        if (
            !item ||
            !item.originalRow ||
            !item.updatedValues ||
            typeof item.updatedValues !== 'object' ||
            Array.isArray(item.updatedValues)
        ) {
            throw new Error('Dữ liệu UPDATE không hợp lệ.');
        }

        if (Object.keys(item.updatedValues).length === 0) {
            throw new Error('UPDATE không có dữ liệu thay đổi.');
        }

        // Bắt buộc phải có đầy đủ Primary Key.
        buildPrimaryKeyWhere(
            item.originalRow,
            primaryKeys,
            'UPDATE'
        );
    }

    // ==========================================
    // 6. VALIDATE DELETE
    // ==========================================

    for (const row of deletes) {
        if (
            !row ||
            typeof row !== 'object' ||
            Array.isArray(row)
        ) {
            throw new Error('Dữ liệu DELETE không hợp lệ.');
        }

        buildPrimaryKeyWhere(
            row,
            primaryKeys,
            'DELETE'
        );
    }

    // ======================================
    // 7. BEGIN TRANSACTION
    // ======================================

    const transaction = await provider.beginTransaction();

    try {
        const transactionExecutor =
            transaction as ITransaction & Partial<CrudStatementExecutor>;

        if (provider.type === 'mysql' && !transactionExecutor.execute) {
            throw new Error('MySQL transaction executor không hợp lệ.');
        }

        const crudOptions: CrudOptions | undefined =
            typeof transactionExecutor.execute === 'function'
                ? {
                    executor: transactionExecutor as CrudStatementExecutor
                }
                : undefined;

        // Giữ nguyên INSERT, UPDATE, DELETE và COMMIT ở đây.

        // ======================================
        // INSERT
        // ======================================

        for (const row of creates) {
            const data: Record<string, unknown> = {};

            for (const [key, value] of Object.entries(row)) {
                if (value !== undefined) {
                    data[key] = value;
                }
            }

            // Không bỏ qua data rỗng.
            // Provider sẽ tự xử lý INSERT với default values.
            const result = await provider.insert(
                tableRef,
                data,
                crudOptions
            );

            if (result.rowsAffected !== 1) {
                throw new Error(
                    `INSERT phải tạo đúng một dòng; thực tế ảnh hưởng ${result.rowsAffected} dòng.`
                );
            }

            summary.inserted += result.rowsAffected;
        }

        // ======================================
        // UPDATE
        // ======================================

        for (const item of edits) {
            const data: Record<string, unknown> = {};

            for (const [key, value] of Object.entries(
                item.updatedValues
            )) {
                if (value !== undefined) {
                    data[key] = value;
                }
            }

            if (Object.keys(data).length === 0) {
                continue;
            }

            const where = buildPrimaryKeyWhere(
                item.originalRow,
                primaryKeys,
                'UPDATE'
            );

            const result = await provider.update(
                tableRef,
                data,
                where,
                crudOptions
            );

            if (result.rowsAffected !== 1) {
                throw new Error(
                    `UPDATE phải ảnh hưởng đúng một dòng; thực tế ảnh hưởng ${result.rowsAffected} dòng. Transaction sẽ được rollback.`
                );
            }

            summary.updated += result.rowsAffected;
        }

        // ======================================
        // DELETE
        // ======================================

        for (const row of deletes) {
            const where = buildPrimaryKeyWhere(
                row,
                primaryKeys,
                'DELETE'
            );

            const result = await provider.delete(
                tableRef,
                where,
                crudOptions
            );

            if (result.rowsAffected !== 1) {
                throw new Error(
                    `DELETE phải ảnh hưởng đúng một dòng; thực tế ảnh hưởng ${result.rowsAffected} dòng. Transaction sẽ được rollback.`
                );
            }

            summary.deleted += result.rowsAffected;
        }

        // ======================================
        // COMMIT
        // ======================================

        await transaction.commit();

    } catch (error) {
        // ======================================
        // ROLLBACK
        // ======================================

        let rollbackError: unknown;

        try {
            if (transaction.isActive) {
                await transaction.rollback();
            }
        } catch (failure) {
            rollbackError = failure;
            console.error(
                '[Provider CRUD] Rollback failed:',
                failure
            );
        }

        if (rollbackError) {
            const originalMessage = error instanceof Error
                ? error.message
                : String(error);
            const rollbackMessage = rollbackError instanceof Error
                ? rollbackError.message
                : String(rollbackError);

            throw new DatabaseError(
                `Transaction failed: ${originalMessage}. Rollback also failed: ${rollbackMessage}. The connection may have been discarded; verify database state before retrying.`,
                'TRANSACTION_FAILED',
                {
                    provider: provider.type,
                    cause: new AggregateError(
                        [error, rollbackError],
                        'Transaction and rollback both failed.'
                    )
                }
            );
        }

        throw error;
    }

    // ==========================================
    // 8. INVALIDATE CACHE AFTER COMMIT
    // ==========================================

    try {
        const { invalidateTableCache } = await import(
            './queryCache.js'
        );

        invalidateTableCache(cfg, tableName);
    } catch (cacheError) {
        console.error(
            '[Provider CRUD] Cache invalidation failed:',
            cacheError
        );
    }

    return summary;
}

export async function providerSaveTableChanges(
    cfg: NamedSqlConfig,
    tableName: string,
    changes: TableChanges,
    schemas: ColumnSchema[],
    primaryKeys: string[]
): Promise<TableSaveResult> {
    const lockKey = getProviderLockKey(cfg);

    return providerTransactionMutex.runExclusive(
        lockKey,
        () => providerSaveTableChangesInternal(
            cfg,
            tableName,
            changes,
            schemas,
            primaryKeys
        )
    );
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
    const locked = await withLockedProvider(
        cfg,
        async provider => {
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
    );

    if (locked.handled) {
        return locked.value;
    }

    const { executeCustomSql } =
        await import('./query/queryExecution.js');

    return executeCustomSql(
        cfg,
        rawQuery,
        page,
        pageSize,
        control as any
    );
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
    const locked = await withLockedProvider(
        cfg,
        async provider => {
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
                totalRows: batch.resultSets.reduce(
                    (sum, rs) => sum + rs.rows.length,
                    0
                )
            };
        }
    );

    if (locked.handled) {
        return locked.value;
    }

    const {
        executeCustomSqlWithResultSets
    } = await import('./query/multiResultExecution.js');

    return executeCustomSqlWithResultSets(
        cfg,
        rawQuery,
        page,
        pageSize,
        control as any
    );
}

// ============================================================
// CONNECTION DISPATCH
// ============================================================

export async function providerConnect(
    cfg: NamedSqlConfig
): Promise<void> {
    await withProviderTransactionLock(cfg, async () => {
        const provider = getProviderForConfig(cfg);

        if (provider) {
            await provider.connect();
            return;
        }

        const { getOrCreatePool } =
            await import('./connectionPool.js');

        await getOrCreatePool(cfg);
    });
}
export async function providerDisconnect(
    cfg: NamedSqlConfig
): Promise<void> {
    await withProviderTransactionLock(cfg, async () => {
        const provider = getProviderForConfig(cfg);

        if (provider) {
            await provider.disconnect();

            const key = getProviderLockKey(cfg);
            providerCache.delete(key);

            return;
        }

        const { closePool } =
            await import('./connectionPool.js');

        await closePool(cfg);
    });
}

export async function providerCloseAllPools(): Promise<void> {
    const providers = [...providerCache.entries()];

    for (const [key, provider] of providers) {
        await providerTransactionMutex.runExclusive(key, async () => {
            try {
                await provider.disconnect();
            } catch {
                // Bỏ qua lỗi khi đóng toàn bộ connection.
            } finally {
                if (providerCache.get(key) === provider) {
                    providerCache.delete(key);
                }
            }
        });
    }

}

export function providerIsPoolConnected(cfg: NamedSqlConfig): boolean {
    if (isNonMssqlProvider(cfg)) {
        const key = getProviderLockKey(cfg);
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
