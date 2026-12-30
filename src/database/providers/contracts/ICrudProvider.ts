import type { QualifiedObjectName } from './providerTypes';

/**
 * Executor thực thi SQL trên connection hiện tại.
 * Transaction có thể cung cấp executor này để CRUD
 * sử dụng cùng connection với transaction.
 */
export interface CrudStatementExecutor {
    execute(
        sql: string,
        values: unknown[]
    ): Promise<{
        rowsAffected: number;
        rows?: Record<string, unknown>[];
    }>;
}

/**
 * Tùy chọn thực thi CRUD.
 */
export interface CrudOptions {
    /**
     * Các cột cần trả về sau INSERT/UPDATE/DELETE.
     */
    returningColumns?: string[];

    /**
     * Executor được cung cấp bởi transaction.
     * Nếu không có, provider tự thực thi theo cơ chế mặc định.
     */
    executor?: CrudStatementExecutor;
}

/**
 * Kết quả CRUD thống nhất giữa các Provider.
 */
export interface CrudResult {
    rowsAffected: number;
    rows?: Record<string, unknown>[];
}

/**
 * CRUD contract dùng chung cho SQLite, MySQL, PostgreSQL.
 */
export interface ICrudProvider {
    insert(
        table: QualifiedObjectName,
        data: Record<string, unknown>,
        options?: CrudOptions
    ): Promise<CrudResult>;

    update(
        table: QualifiedObjectName,
        data: Record<string, unknown>,
        where: Record<string, unknown>,
        options?: CrudOptions
    ): Promise<CrudResult>;

    delete(
        table: QualifiedObjectName,
        where: Record<string, unknown>,
        options?: CrudOptions
    ): Promise<CrudResult>;
}