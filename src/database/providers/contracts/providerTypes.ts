export type DatabaseProviderType = 'mssql' | 'sqlite' | 'mysql' | 'postgres';

export interface DatabaseProviderCapabilities {
    multipleResultSets: boolean;
    transactions: boolean;
    storedProcedures: boolean;
    functions: boolean;
    schemas: boolean;
    views: boolean;
    materializedViews: boolean;
    returningClause: boolean;
    parameterizedQueries: boolean;
    connectionPooling: boolean;
    streaming: boolean;
    cancellation: boolean;
    batchMode: boolean;
}

export interface QualifiedObjectName {
    database?: string;
    schema?: string;
    name: string;
}

export interface DatabaseTableInfo {
    name: string;
    schema?: string;
    database?: string;
    type: 'table' | 'view';
    comment?: string | null;
}

export interface DatabaseViewInfo extends DatabaseTableInfo {
    type: 'view';
    materialized?: boolean;
    definition?: string | null;
}

export interface DatabaseColumnInfo {
    name: string;
    dataType: string;
    isNullable: boolean;
    isPrimaryKey: boolean;
    ordinalPosition?: number;
    isIdentity?: boolean;
    isComputed?: boolean;
    isRowVersion?: boolean;
    hasDefault?: boolean;
    defaultValue?: string | null;
    maxLength?: number | null;
    precision?: number | null;
    scale?: number | null;
    isGenerated?: boolean;
}

export interface DatabasePrimaryKey {
    name: string;
    columns: string[];
}

export interface DatabaseForeignKey {
    name: string;
    columns: string[];
    referencedSchema?: string;
    referencedTable: string;
    referencedColumns: string[];
}

export interface DatabaseIndexInfo {
    name: string;
    columns: string[];
    isUnique: boolean;
    isPrimary?: boolean;
    isPartial?: boolean;
}

export interface DatabaseRoutineParameterInfo {
    name: string;
    dataType: string;
    mode: 'in' | 'out' | 'inout';
}

export interface DatabaseRoutineInfo {
    name: string;
    schema?: string;
    type: 'procedure' | 'function';
    parameters?: DatabaseRoutineParameterInfo[];
    definition?: string | null;
}

export interface DatabaseQueryParameter {
    name: string;
    value: unknown;
}

export interface DatabaseQueryResultSet {
    columns: string[];
    rows: Record<string, unknown>[];
    rowsAffected: number;
}

export interface DatabaseBatchResult {
    resultSets: DatabaseQueryResultSet[];
    rowsAffected: number[];
    isMultiResult: boolean;
}

export interface DatabaseQueryResultColumn {
    name: string;
    dataType?: string;
    nullable?: boolean;
}

export interface DatabaseQueryResult {
    columns: string[];
    columnTypes?: DatabaseQueryResultColumn[];
    rows: Record<string, unknown>[];
    rowsAffected: number;
    resultSets?: DatabaseQueryResult[];
}

export interface DatabaseSslOptions {
    ca?: string;
    cert?: string;
    key?: string;
    rejectUnauthorized?: boolean;
    [key: string]: unknown;
}

export interface DatabaseConnectionBase {
    name: string;
    provider: DatabaseProviderType;
    database?: string;
    connectTimeout?: number;
    requestTimeout?: number;
}

export interface MsSqlConnectionConfig extends DatabaseConnectionBase {
    provider: 'mssql';
    server: string;
    port?: number;
    database: string;
    user: string;
    password?: string;
    options?: {
        encrypt?: boolean;
        trustServerCertificate?: boolean;
        enableArithAbort?: boolean;
        [key: string]: unknown;
    };
}

export interface SQLiteConnectionConfig extends DatabaseConnectionBase {
    provider: 'sqlite';
    database: string;
    readOnly?: boolean;
    busyTimeoutMs?: number;
}

export interface MySqlConnectionConfig extends DatabaseConnectionBase {
    provider: 'mysql';
    host: string;
    port?: number;
    database: string;
    user: string;
    password?: string;
    ssl?: boolean | DatabaseSslOptions;
}

export interface PostgresConnectionConfig extends DatabaseConnectionBase {
    provider: 'postgres';
    host: string;
    port?: number;
    database: string;
    user: string;
    password?: string;
    ssl?: boolean | DatabaseSslOptions;
}

export type DatabaseConnectionConfig =
    | MsSqlConnectionConfig
    | SQLiteConnectionConfig
    | MySqlConnectionConfig
    | PostgresConnectionConfig;

export interface LegacySqlServerConnectionConfig {
    name: string;
    server: string;
    port?: number;
    database: string;
    user: string;
    password?: string;
    provider?: 'mssql' | 'sqlite' | 'mysql';
    options?: {
        encrypt?: boolean;
        trustServerCertificate?: boolean;
        [key: string]: unknown;
    };
}

export type DatabaseErrorCode =
    | 'CONNECT_FAILED'
    | 'QUERY_FAILED'
    | 'TRANSACTION_FAILED'
    | 'INVALID_ARGUMENT'
    | 'METADATA_UNAVAILABLE'
    | 'NOT_SUPPORTED'
    | 'TIMEOUT'
    | 'UNKNOWN';

export interface DatabaseErrorOptions {
    provider?: DatabaseProviderType;
    cause?: unknown;
    retryable?: boolean;
}

export class DatabaseError extends Error {
    readonly code: DatabaseErrorCode;
    readonly provider?: DatabaseProviderType;
    readonly retryable: boolean;

    constructor(
        message: string,
        code: DatabaseErrorCode,
        options: DatabaseErrorOptions = {}
    ) {
        super(message, { cause: options.cause });
        this.name = 'DatabaseError';
        this.code = code;
        this.provider = options.provider;
        this.retryable = options.retryable ?? false;
    }
}

export interface TransactionOptions {
    isolationLevel?: string;
}