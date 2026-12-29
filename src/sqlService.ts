
/**
 * SQL Service Facade
 *
 * Public entry point for SQL Server services.
 *
 * Business logic is implemented in src/database/.
 * Existing consumers should continue importing from this file.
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
    getOrCreatePool
} from './database/connectionPool';

// ============================================================
// CONFIGURATION
// ============================================================

export {
    loadConfigsFromFile,
    selectDatabaseConfig
} from './database/configService';

// ============================================================
// METADATA
// ============================================================

export {
    fetchDatabaseList,
    fetchTableListInDatabase,
    fetchTableColumnsInDatabase,
    fetchTableList,
    fetchViewList,
    fetchStoredProcedureList,
    fetchStoredProcedureTableList,
    fetchPrimaryKeys,
    fetchTableSchema,
    fetchViewDefinition,
    fetchStoredProcedureDefinition
} from './database/metadataService';

// ============================================================
// TABLE DATA
// ============================================================

export {
    fetchTableData
} from './database/tableDataService';

// ============================================================
// CRUD
// ============================================================

export {
    insertTableRow,
    updateTableRow,
    deleteTableRow,
    saveTableChanges
} from './database/crudService';

// ============================================================
// QUERY ENGINE
// ============================================================

export {
    executeCustomSql,
    streamFullTableData,
    streamFullCustomQueryData,
    executeCustomSqlWithResultSets
} from './database/queryService';

// ============================================================
// CACHE
// ============================================================

import {
    clearQueryCache
} from './database/queryCache';

// ============================================================
// CONNECTION CLEANUP
// ============================================================

import {
    closeAllPools
} from './database/connectionPool';

/**
 * Backward-compatible cleanup API.
 *
 * Clears query cache and closes all SQL Server pools.
 */
export async function clearAllPoolsAndCache(): Promise<void> {
    clearQueryCache();
    await closeAllPools();
}
