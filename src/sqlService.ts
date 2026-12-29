
/**
 * SQL Service Facade
 *
 * Public entry point for SQL services.
 *
 * Business logic is implemented in src/database/.
 * Existing consumers should continue importing from this file.
 *
 * Các hàm được dispatch dựa trên cfg.provider:
 * - Nếu provider là 'mssql' (hoặc không có): dùng đường dẫn legacy (mssql).
 * - Nếu provider là 'sqlite' | 'mysql' | 'postgres': dùng Provider abstraction.
 */

// ============================================================
// TYPES
// ============================================================

export type {
    NamedSqlConfig,
    PaginatedQueryResult,
    ColumnSchema,
    SqlStreamResult,
    SqlStreamOptions,
    QueryResultSet,
    MultiResultQueryResult
} from './database/types';

// ============================================================
// CONNECTION POOL
// ============================================================

export {
    getConnectionKey,
    getOrCreatePool,
    closePool,
    closeAllPools,
    isPoolConnected,
    initSecretStorage,
    storePassword,
    withDatabase
} from './database/connectionPool';

// ============================================================
// CONFIGURATION
// ============================================================

export {
    loadConfigsFromFile,
    selectDatabaseConfig
} from './database/configService';

// ============================================================
// METADATA (Provider-aware dispatch)
// ============================================================

export {
    providerFetchDatabaseList as fetchDatabaseList,
    providerFetchSchemaList as fetchSchemaList,
    providerFetchTableList as fetchTableList,
    providerFetchTableListInDatabase as fetchTableListInDatabase,
    providerFetchViewList as fetchViewList,
    providerFetchStoredProcedureList as fetchStoredProcedureList,
    providerFetchStoredProcedureTableList as fetchStoredProcedureTableList,
    providerFetchPrimaryKeys as fetchPrimaryKeys,
    providerFetchTableSchema as fetchTableSchema,
    providerFetchForeignKeys as fetchForeignKeys,
    providerFetchIndexObjects as fetchIndexObjects,
    providerFetchViewDefinition as fetchViewDefinition,
    providerFetchStoredProcedureDefinition as fetchStoredProcedureDefinition,
    providerFetchFunctionDefinition as fetchFunctionDefinition
} from './database/providerService';

// ============================================================
// TABLE DATA (Provider-aware dispatch)
// ============================================================

export {
    providerFetchTableData as fetchTableData
} from './database/providerService';

// ============================================================
// CRUD (Provider-aware dispatch)
// ============================================================

export {
    providerInsertTableRow as insertTableRow,
    providerUpdateTableRow as updateTableRow,
    providerDeleteTableRow as deleteTableRow,
    providerSaveTableChanges as saveTableChanges,
    type TableChanges,
    type TableSaveResult
} from './database/providerService';

// ============================================================
// QUERY ENGINE (Provider-aware dispatch)
// ============================================================

export {
    providerExecuteCustomSql as executeCustomSql,
    providerExecuteCustomSqlWithResultSets as executeCustomSqlWithResultSets
} from './database/providerService';

export {
    streamFullTableData,
    streamFullCustomQueryData
} from './database/query/exportQueryService';

// ============================================================
// CACHE
// ============================================================

export {
    clearQueryCache,
    invalidateTableCache,
    getCachedTableData,
    setCachedTableData
} from './database/queryCache';

// ============================================================
// CONNECTION CLEANUP
// ============================================================

import {
    clearQueryCache as clearQueryCacheFn
} from './database/queryCache';
import { closeAllPools as closeAllPoolsFn } from './database/connectionPool';

export async function clearAllPoolsAndCache(): Promise<void> {
    clearQueryCacheFn();
    await closeAllPoolsFn();
}

// ============================================================
// PROVIDER REGISTRY
// ============================================================

export {
    createProvider,
    providerGetRegisteredProviderTypes as getRegisteredProviderTypes,
    type IDatabaseProvider
} from './database/providerService';
