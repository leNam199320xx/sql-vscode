
import type {
    NamedSqlConfig,
    QueryResultSet,
    ColumnSchema
} from '../../sqlService';

import {
    saveTableChanges
} from '../../sqlService';

import {
    QueryEditorSession
} from './queryEditorSession';

/**
 * Cấu trúc dữ liệu thay đổi của Grid.
 *
 * UPDATE giữ nguyên cấu trúc:
 * {
 *     originalRow,
 *     updatedValues
 * }
 */
export interface ResultSetCrudChanges {
    creates: Record<string, unknown>[];
    edits: Array<{
        originalRow: Record<string, unknown>;
        updatedValues: Record<string, unknown>;
    }>;
    deletes: Record<string, unknown>[];
}

/**
 * Kết quả thao tác Save.
 */
export interface ResultSetSaveOutcome {
    success: boolean;
    stale: boolean;
    resultSetIndex: number;

    /**
     * SQL transaction đã commit hay chưa.
     */
    committed?: boolean;

    /**
     * Refresh sau commit có thành công hay không.
     */
    refreshed?: boolean;

    summary?: {
        inserted: number;
        updated: number;
        deleted: number;
    };

    error?: unknown;
    refreshError?: unknown;
}

/**
 * Kết quả Refresh.
 */
export interface ResultSetRefreshOutcome {
    success: boolean;
    stale: boolean;
    resultSetIndex: number;
    resultSet?: QueryResultSet;
    error?: unknown;
}

/**
 * Callback tải lại duy nhất Result Set được yêu cầu.
 *
 * Callback phải kiểm tra generation trước khi trả kết quả.
 */
export type RefreshResultSetHandler = (
    resultSetIndex: number,
    generation: number
) => Promise<QueryResultSet>;

/**
 * Quản lý Save và Refresh Result Sets.
 *
 * Không trực tiếp xử lý transaction.
 * Transaction được quản lý bởi saveTableChanges().
 */
export class ResultSetCrud {
    constructor(
        private readonly config: NamedSqlConfig,
        private readonly session: QueryEditorSession,
        private readonly refreshHandler: RefreshResultSetHandler
    ) {}

    /**
     * Lưu thay đổi của một Result Set.
     */
    async save(
        resultSetIndex: number,
        changes: ResultSetCrudChanges
    ): Promise<ResultSetSaveOutcome> {
        const generation = this.session.getGeneration();

        const resultSet = this.session.getResultSet(resultSetIndex);

        if (!resultSet) {
            return {
                success: false,
                stale: false,
                resultSetIndex,
                committed: false,
                error: new Error('Result Set không tồn tại.')
            };
        }

        if (!resultSet.canEdit || !resultSet.sourceTable) {
            return {
                success: false,
                stale: false,
                resultSetIndex,
                committed: false,
                error: new Error(
                    resultSet.readOnlyReason ||
                    'Result Set hiện tại chỉ cho phép đọc.'
                )
            };
        }

        const creates = Array.isArray(changes?.creates)
            ? changes.creates
            : [];

        const edits = Array.isArray(changes?.edits)
            ? changes.edits
            : [];

        const deletes = Array.isArray(changes?.deletes)
            ? changes.deletes
            : [];

        if (
            creates.length === 0 &&
            edits.length === 0 &&
            deletes.length === 0
        ) {
            return {
                success: true,
                stale: false,
                resultSetIndex,
                committed: true,
                refreshed: true,
                summary: {
                    inserted: 0,
                    updated: 0,
                    deleted: 0
                }
            };
        }

        let summary: {
            inserted: number;
            updated: number;
            deleted: number;
        };

        try {
            summary = await saveTableChanges(
                this.config,
                resultSet.sourceTable,
                {
                    creates,
                    edits,
                    deletes
                },
                resultSet.schema as ColumnSchema[],
                resultSet.primaryKeys
            );
        } catch (error) {
            return {
                success: false,
                stale: !this.session.isCurrent(generation),
                resultSetIndex,
                committed: false,
                error
            };
        }

        // SQL transaction đã commit.
        // Không được coi lỗi refresh là lỗi transaction.
        if (!this.session.isCurrent(generation)) {
            return {
                success: true,
                stale: true,
                resultSetIndex,
                committed: true,
                refreshed: false,
                summary
            };
        }

        try {
            const refreshedResultSet = await this.refreshHandler(
                resultSetIndex,
                generation
            );

            if (!this.session.isCurrent(generation)) {
                return {
                    success: true,
                    stale: true,
                    resultSetIndex,
                    committed: true,
                    refreshed: false,
                    summary
                };
            }

            const updated = this.session.replaceResultSet(
                generation,
                resultSetIndex,
                refreshedResultSet
            );

            if (!updated) {
                return {
                    success: true,
                    stale: true,
                    resultSetIndex,
                    committed: true,
                    refreshed: false,
                    summary
                };
            }

            return {
                success: true,
                stale: false,
                resultSetIndex,
                committed: true,
                refreshed: true,
                summary
            };

        } catch (refreshError) {
            return {
                success: true,
                stale: !this.session.isCurrent(generation),
                resultSetIndex,
                committed: true,
                refreshed: false,
                summary,
                refreshError
            };
        }
    }

    /**
     * Refresh riêng một Result Set.
     */
    async refresh(
        resultSetIndex: number
    ): Promise<ResultSetRefreshOutcome> {
        const generation = this.session.getGeneration();

        if (!this.session.getResultSet(resultSetIndex)) {
            return {
                success: false,
                stale: false,
                resultSetIndex,
                error: new Error('Result Set không tồn tại.')
            };
        }

        try {
            const refreshedResultSet = await this.refreshHandler(
                resultSetIndex,
                generation
            );

            if (!this.session.isCurrent(generation)) {
                return {
                    success: false,
                    stale: true,
                    resultSetIndex
                };
            }

            const updated = this.session.replaceResultSet(
                generation,
                resultSetIndex,
                refreshedResultSet
            );

            if (!updated) {
                return {
                    success: false,
                    stale: true,
                    resultSetIndex
                };
            }

            return {
                success: true,
                stale: false,
                resultSetIndex,
                resultSet: refreshedResultSet
            };

        } catch (error) {
            return {
                success: false,
                stale: !this.session.isCurrent(generation),
                resultSetIndex,
                error
            };
        }
    }
}
