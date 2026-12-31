
import type * as sql from 'mssql';
import type * as vscode from 'vscode';

/**
 * SQL Server connection configuration.
 */
export interface NamedSqlConfig extends sql.config {
    name: string;
    provider?: 'mssql' | 'sqlite' | 'mysql' | 'postgres';
}

/**
 * Result returned by paginated SQL queries.
 */
export interface PaginatedQueryResult {
    rows: any[];
    columns?: string[];
    rowsAffected: number;
    isPaginated: boolean;
    page: number;
    pageSize: number;
    totalRows: number;
}

/**
 * SQL Server table column metadata.
 */
export interface ColumnSchema {
    columnName: string;
    dataType: string;
    isNullable: boolean;
    isIdentity: boolean;
    isComputed?: boolean;
    hasDefault?: boolean;
    isRowVersion?: boolean;
    maxLength?: number | null;
}

/**
 * Result returned by SQL streaming operations.
 */
export interface SqlStreamResult {
    columns: string[];
    rowCount: number;
    rowsAffected: number[];
}

/**
 * Options for processing SQL streaming results.
 */
export interface SqlStreamOptions {
    onColumns?: (
        columns: string[]
    ) => void | Promise<void>;

    onRow: (
        row: Record<string, any>
    ) => void | Promise<void>;

    cancellationToken?: vscode.CancellationToken;
    parameters?: Array<{ name: string; value: unknown }>;
}

/**
 * Một tập kết quả độc lập từ SQL Server.
 */

/**
 * Một tập kết quả độc lập từ SQL Server.
 */
export interface QueryResultSet {
    index: number;
    name: string;
    columns: string[];
    rows: any[];
    rowCount: number;

    // Source metadata.
    sourceTable?: string;
    primaryKeys: string[];
    /** PK nếu có; nếu không, unique key dùng để định danh dòng khi CRUD. */
    editKeys?: string[];
    schema: ColumnSchema[];

    // Edit capability.
    canEdit: boolean;
    readOnlyReason?: string;
}

/**
 * Kết quả thực thi một SQL batch.
 */
export interface MultiResultQueryResult {
    resultSets: QueryResultSet[];
    resultSetCount: number;
    isMultiResult: boolean;
    rowsAffected: number[];
    isPaginated: boolean;
    page: number;
    pageSize: number;
    totalRows: number;
}
