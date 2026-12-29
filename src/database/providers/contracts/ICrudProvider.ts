import type { QualifiedObjectName } from './providerTypes';

export interface CrudOptions {
    returningColumns?: string[];
}

export interface CrudResult {
    rowsAffected: number;
    rows?: Record<string, unknown>[];
}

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