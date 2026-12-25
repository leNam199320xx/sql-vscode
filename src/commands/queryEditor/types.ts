
import type {
    NamedSqlConfig,
    QueryResultSet
} from '../../sqlService';

/**
 * Trạng thái phiên làm việc của Query Editor.
 */
export interface QueryEditorSessionState {
    lastExecutedQuery?: string;
    currentResultSets: QueryResultSet[];
    lastExecutedPage: number;
    queryGeneration: number;
}

/**
 * Metadata vật lý của bảng SQL Server.
 */
export interface ResultSetTableMetadata {
    primaryKeys: string[];
    schema: import('../../sqlService').ColumnSchema[];
}

/**
 * Kết quả phân tích và ánh xạ Result Set.
 */
export interface ResultSetMapping {
    sourceTable?: string;
    primaryKeys: string[];
    schema: import('../../sqlService').ColumnSchema[];
    canEdit: boolean;
    readOnlyReason?: string;
}

/**
 * Context dùng chung cho các module Query Editor.
 */
export interface QueryEditorContext {
    selectedConfig: NamedSqlConfig;
    session: QueryEditorSessionState;
}

/**
 * Kết quả thực thi một lần Query.
 */
export interface QueryExecutionOutcome {
    success: boolean;
    stale: boolean;
    resultSets?: QueryResultSet[];
    error?: unknown;
    generation: number;
}

/**
 * Thông tin định danh một Result Set.
 */
export interface ResultSetReference {
    index: number;
    generation: number;
}

/**
 * Dữ liệu CRUD gửi từ Webview.
 */
export interface ResultSetCrudChanges {
    creates: Record<string, unknown>[];
    edits: Record<string, unknown>[];
    deletes: Record<string, unknown>[];
}

/**
 * Kết quả Save CRUD.
 */
export interface ResultSetCrudSummary {
    inserted: number;
    updated: number;
    deleted: number;
}

/**
 * Tham số Export một Result Set.
 */
export interface ResultSetExportRequest {
    resultSetIndex: number;
    format: 'csv' | 'json';
}

/**
 * Thông tin phân trang hiện tại.
 */
export interface QueryEditorPagination {
    page: number;
    pageSize: number;
    totalRows: number;
    isPaginated: boolean;
}

/**
 * Callback kiểm tra một phiên truy vấn còn hợp lệ.
 */
export type IsCurrentQueryGeneration = (
    generation: number
) => boolean;
