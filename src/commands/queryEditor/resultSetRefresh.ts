
import {
    executeCustomSqlWithResultSets,
    type NamedSqlConfig,
    type QueryResultSet
} from '../../sqlService';

import {
    analyzeSqlBatch
} from '../../database/resultSetSource';

import {
    QueryEditorSession
} from './queryEditorSession';

import {
    enrichResultSets
} from './resultSetMetadata';

export interface ResultSetRefreshOptions {
    config: NamedSqlConfig;
    session: QueryEditorSession;
}

export class ResultSetRefresh {
    private readonly config: NamedSqlConfig;
    private readonly session: QueryEditorSession;

    constructor(options: ResultSetRefreshOptions) {
        this.config = options.config;
        this.session = options.session;
    }

    async refresh(
        resultSetIndex: number,
        generation: number
    ): Promise<QueryResultSet> {
        if (!this.session.isCurrent(generation)) {
            throw new Error(
                'Query đã thay đổi. Không thể Refresh Result Set cũ.'
            );
        }

        const queryText = this.session.getLastExecutedQuery();

        if (!queryText || !queryText.trim()) {
            throw new Error(
                'Không tìm thấy SQL đã thực thi.'
            );
        }

        const currentResultSets = this.session.getResultSets();

        if (
            !Number.isInteger(resultSetIndex) ||
            resultSetIndex < 0 ||
            resultSetIndex >= currentResultSets.length
        ) {
            throw new Error(
                'Result Set index không hợp lệ.'
            );
        }

        const originalResultSet = currentResultSets[resultSetIndex];

        const analysis = analyzeSqlBatch(queryText);

        if (!analysis.isMappingSafe) {
            throw new Error(
                analysis.reason ||
                'Không thể ánh xạ an toàn SQL batch.'
            );
        }

        if (
            analysis.resultStatements.length !==
            currentResultSets.length
        ) {
            throw new Error(
                'Số lượng SQL Statement không khớp Result Sets.'
            );
        }

        const statement =
            analysis.resultStatements[resultSetIndex];

        if (!statement || statement.kind !== 'select') {
            throw new Error(
                'Result Set không tương ứng với SELECT.'
            );
        }

        // Chỉ thực thi SELECT của Result Set đang được yêu cầu.
        const queryResult =
            await executeCustomSqlWithResultSets(
                this.config,
                statement.text,
                this.session.getLastExecutedPage()
            );

        if (!this.session.isCurrent(generation)) {
            throw new Error(
                'Query đã thay đổi trong khi Refresh.'
            );
        }

        const rawResultSets = queryResult.resultSets;

        if (
            !Array.isArray(rawResultSets) ||
            rawResultSets.length !== 1
        ) {
            throw new Error(
                'SELECT Refresh không trả về đúng một Result Set.'
            );
        }

        const enriched = await enrichResultSets(
            this.config,
            statement.text,
            rawResultSets
        );

        if (!this.session.isCurrent(generation)) {
            throw new Error(
                'Query đã thay đổi trong khi đọc metadata.'
            );
        }

        const refreshed = enriched[0];

        if (!refreshed) {
            throw new Error(
                'Không nhận được dữ liệu Result Set sau Refresh.'
            );
        }

        /*
         * Giữ identity của Result Set trong SQL batch ban đầu.
         * Không để index/name bị thay đổi thành giá trị của SELECT đơn lẻ.
         */
        return {
            ...originalResultSet,
            ...refreshed,
            index: originalResultSet.index,
            name: originalResultSet.name
        };
    }
}
