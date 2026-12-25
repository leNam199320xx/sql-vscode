
import type {
    NamedSqlConfig,
    QueryResultSet
} from '../../sqlService';

import {
    analyzeSqlBatch
} from '../../database/resultSetSource';

import {
    QueryEditorSession
} from './queryEditorSession';

/**
 * Kết quả yêu cầu Full Result Export.
 */
export interface FullResultExportRequest {
    resultSetIndex: number;
    format: 'csv' | 'json';
}

/**
 * Snapshot dữ liệu Grid Export nhận từ Webview.
 *
 * Bao gồm Pending Edits và New Rows.
 * Không bao gồm Deleted Rows.
 * Giữ nguyên filter và thứ tự dòng hiện tại.
 */
export interface GridExportSnapshot {
    columns: string[];
    rows: Record<string, unknown>[];
}

/**
 * Callback thực hiện Grid Export.
 */
export type GridExportHandler = (
    snapshot: GridExportSnapshot,
    format: 'csv' | 'json'
) => Promise<void>;

/**
 * Callback thực hiện Full Result Export.
 *
 * query ở đây phải là một SELECT đơn đã được xác định
 * an toàn, không phải SQL batch ban đầu.
 */
export type FullResultExportHandler = (
    config: NamedSqlConfig,
    query: string,
    resultSet: QueryResultSet,
    request: FullResultExportRequest
) => Promise<void>;

/**
 * Quản lý yêu cầu Export của Query Editor.
 *
 * Grid Export:
 * - Sử dụng snapshot từ Webview.
 * - Không chạy lại SQL.
 *
 * Full Result Export:
 * - Phân tích SQL batch.
 * - Xác định SELECT tương ứng Result Set.
 * - Chỉ cho phép mapping an toàn.
 * - Giao việc streaming cho Controller.
 */
export class QueryExport {
    constructor(
        private readonly config: NamedSqlConfig,
        private readonly session: QueryEditorSession,
        private readonly gridExportHandler: GridExportHandler,
        private readonly fullExportHandler: FullResultExportHandler
    ) {}

    /**
     * Kiểm tra định dạng Export.
     */
    private validateFormat(
        format: string
    ): asserts format is 'csv' | 'json' {
        if (format !== 'csv' && format !== 'json') {
            throw new Error('Định dạng Export không hợp lệ.');
        }
    }

    /**
     * Export snapshot hiện tại của Grid.
     *
     * Không đọc lại SQL và không truy cập database.
     */
    async exportGrid(
        snapshot: GridExportSnapshot,
        format: 'csv' | 'json'
    ): Promise<void> {
        this.validateFormat(format);

        if (
            !snapshot ||
            !Array.isArray(snapshot.columns) ||
            !Array.isArray(snapshot.rows)
        ) {
            throw new Error('Grid Export snapshot không hợp lệ.');
        }

        await this.gridExportHandler(snapshot, format);
    }

    /**
     * Xác định SELECT tương ứng với Result Set.
     *
     * Không sử dụng splitSqlStatements() để đoán mapping.
     * Chỉ chấp nhận kết quả phân tích batch an toàn.
     */
    private getQueryForResultSet(
        resultSetIndex: number,
        resultSetCount: number,
        queryText: string
    ): string {
        let analysis: ReturnType<typeof analyzeSqlBatch>;

        try {
            analysis = analyzeSqlBatch(queryText);
        } catch {
            throw new Error(
                'Không thể phân tích SQL batch để xác định câu SELECT an toàn.'
            );
        }

        if (!analysis.isMappingSafe) {
            throw new Error(
                'SQL batch không hỗ trợ mapping an toàn giữa câu SQL và Result Set.'
            );
        }

        if (
            !Array.isArray(analysis.resultStatements) ||
            analysis.resultStatements.length !== resultSetCount
        ) {
            throw new Error(
                'Số lượng câu SQL không khớp với số lượng Result Sets.'
            );
        }

        const statement = analysis.resultStatements[resultSetIndex];

        if (!statement || statement.kind !== 'select') {
            throw new Error(
                'Result Set được chọn không tương ứng với một câu SELECT an toàn.'
            );
        }

        const query = statement.text;

        if (typeof query !== 'string' || !query.trim()) {
            throw new Error(
                'Không xác định được câu SELECT hợp lệ cho Result Set.'
            );
        }

        return query.trim();
    }

    /**
     * Export toàn bộ dữ liệu DB của một Result Set.
     *
     * Chỉ chạy lại SELECT tương ứng với Result Set đang chọn.
     * Không bao gồm Pending Edits chưa Save trên Grid.
     */
    async exportFullResult(
        request: FullResultExportRequest
    ): Promise<void> {
        this.validateFormat(request.format);

        if (
            !Number.isInteger(request.resultSetIndex) ||
            request.resultSetIndex < 0
        ) {
            throw new Error('Result Set index không hợp lệ.');
        }

        const generation = this.session.getGeneration();

        const resultSets = this.session.getResultSets();

        const resultSet = resultSets[request.resultSetIndex];

        if (!resultSet) {
            throw new Error('Result Set không tồn tại.');
        }

        const queryText = this.session.getLastExecutedQuery();

        if (!queryText || !queryText.trim()) {
            throw new Error(
                'Không có câu SQL hợp lệ để thực hiện Full Export.'
            );
        }

        if (!this.session.isCurrent(generation)) {
            throw new Error(
                'Query đã thay đổi. Vui lòng thực hiện lại Export.'
            );
        }

        const query = this.getQueryForResultSet(
            request.resultSetIndex,
            resultSets.length,
            queryText
        );

        // Kiểm tra lại Session trước khi bắt đầu Export.
        if (!this.session.isCurrent(generation)) {
            throw new Error(
                'Query đã thay đổi. Vui lòng thực hiện lại Export.'
            );
        }

        await this.fullExportHandler(
            this.config,
            query,
            resultSet,
            request
        );
    }
}
