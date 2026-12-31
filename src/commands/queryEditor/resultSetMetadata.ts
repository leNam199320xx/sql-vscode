
import type {
    NamedSqlConfig,
    QueryResultSet,
    ColumnSchema
} from '../../sqlService';

import {
    fetchPrimaryKeys,
    fetchIndexObjects,
    fetchTableSchema
} from '../../sqlService';

import {
    analyzeSqlBatch,
    extractEditableTableSource
} from '../../database/resultSetSource';

/**
 * Chuẩn hóa tên cột để so sánh không phân biệt hoa thường.
 */
function normalizeColumnName(name: string): string {
    return String(name ?? '').trim().toLowerCase();
}

/**
 * Kiểm tra Result Set có tên cột trùng nhau không.
 */
function hasDuplicateColumns(columns: string[]): boolean {
    const seen = new Set<string>();

    for (const column of columns) {
        const normalized = normalizeColumnName(column);

        if (!normalized || seen.has(normalized)) {
            return true;
        }

        seen.add(normalized);
    }

    return false;
}

/**
 * Kiểm tra các cột Result Set có tồn tại trong schema bảng không.
 */
function validateResultColumns(
    resultColumns: string[],
    schema: ColumnSchema[]
): boolean {
    if (!resultColumns.length || !schema.length) {
        return false;
    }

    const schemaColumns = new Set(
        schema.map(column =>
            normalizeColumnName(column.columnName)
        )
    );

    return resultColumns.every(column =>
        schemaColumns.has(normalizeColumnName(column))
    );
}

/**
 * Kiểm tra tất cả khóa chính có xuất hiện trong Result Set không.
 */
function containsAllPrimaryKeys(
    resultColumns: string[],
    primaryKeys: string[]
): boolean {
    if (!primaryKeys.length) {
        return false;
    }

    const resultColumnSet = new Set(
        resultColumns.map(normalizeColumnName)
    );

    return primaryKeys.every(key =>
        resultColumnSet.has(normalizeColumnName(key))
    );
}

/**
 * Tạo Result Set read-only, giữ nguyên dữ liệu gốc.
 */
function createReadOnlyResult(
    resultSet: QueryResultSet,
    reason: string,
    sourceTable?: string,
    primaryKeys?: string[],
    schema?: ColumnSchema[]
): QueryResultSet {
    return {
        ...resultSet,
        sourceTable: sourceTable ?? resultSet.sourceTable,
        primaryKeys: primaryKeys ?? resultSet.primaryKeys ?? [],
        schema: schema ?? resultSet.schema ?? [],
        canEdit: false,
        readOnlyReason: reason
    };
}

/**
 * Phân tích metadata cho một Result Set đã được xác định
 * statement SELECT tương ứng và mapping batch an toàn.
 */
async function enrichSingleResultSet(
    config: NamedSqlConfig,
    resultSet: QueryResultSet,
    statement: string,
    metadataCache: Map<
        string,
        Promise<{
            primaryKeys: string[];
            editKeys: string[];
            schema: ColumnSchema[];
        }>
    >
): Promise<QueryResultSet> {
    const sourceTable = extractEditableTableSource(statement);

    if (!sourceTable) {
        return createReadOnlyResult(
            resultSet,
            'Truy vấn không phải SELECT đơn bảng có thể chỉnh sửa.'
        );
    }

    const sourceParts = sourceTable
        .split('.')
        .map(part => part.replace(/^\[|\]$/g, ''));

    if (
        sourceParts.length === 3 &&
        sourceParts[0].toLowerCase() !==
            String(config.database || '').toLowerCase()
    ) {
        return createReadOnlyResult(
            resultSet,
            `Chỉnh sửa bảng thuộc database khác "${sourceParts[0]}" chưa được hỗ trợ.`
        );
    }

    const cacheKey = sourceTable.toLowerCase();

    let metadataPromise = metadataCache.get(cacheKey);

    if (!metadataPromise) {
        metadataPromise = Promise.all([
            fetchPrimaryKeys(config, sourceTable),
            fetchTableSchema(config, sourceTable),
            fetchIndexObjects(config, sourceTable)
        ]).then(([primaryKeys, schema, indexes]) => {
            // Ưu tiên PK. Nếu không có PK, chỉ chấp nhận unique index
            // không-filtered và tất cả cột phải có mặt trong Result Set.
            const uniqueCandidates = indexes
                .filter(index => index.isUnique && !index.isPrimary && index.columns.length > 0)
                .map(index => index.columns);
            const editKeys = primaryKeys.length > 0
                ? primaryKeys
                : uniqueCandidates.find(keys =>
                    keys.every(key => schema.some(column =>
                        normalizeColumnName(column.columnName) === normalizeColumnName(key)
                    ))
                ) ?? [];
            return { primaryKeys, editKeys, schema };
        });

        metadataCache.set(cacheKey, metadataPromise);
    }

    let metadata: {
        primaryKeys: string[];
        editKeys: string[];
        schema: ColumnSchema[];
    };

    try {
        metadata = await metadataPromise;
    } catch {
        return createReadOnlyResult(
            resultSet,
            `Không thể tải metadata của bảng ${sourceTable}.`,
            sourceTable
        );
    }

    const { primaryKeys, schema } = metadata;

    if (!schema.length) {
        return createReadOnlyResult(
            resultSet,
            `Không tìm thấy schema của bảng ${sourceTable}.`,
            sourceTable,
            primaryKeys,
            schema
        );
    }

    if (!metadata.editKeys.length) {
        return createReadOnlyResult(
            resultSet,
            `Bảng ${sourceTable} không có Primary Key hoặc unique key phù hợp để định danh dòng.`,
            sourceTable,
            primaryKeys,
            schema
        );
    }

    const columns = Array.isArray(resultSet.columns)
        ? resultSet.columns
        : [];

    if (!columns.length) {
        return createReadOnlyResult(
            resultSet,
            'Result Set không có thông tin cột.',
            sourceTable,
            primaryKeys,
            schema
        );
    }

    if (hasDuplicateColumns(columns)) {
        return createReadOnlyResult(
            resultSet,
            'Result Set có tên cột trùng nhau.',
            sourceTable,
            primaryKeys,
            schema
        );
    }

    if (!validateResultColumns(columns, schema)) {
        return createReadOnlyResult(
            resultSet,
            'Result Set chứa cột không ánh xạ trực tiếp được vào bảng nguồn.',
            sourceTable,
            primaryKeys,
            schema
        );
    }

    if (!containsAllPrimaryKeys(columns, metadata.editKeys)) {
        return createReadOnlyResult(
            resultSet,
            'Result Set không chứa đầy đủ các cột định danh duy nhất (Primary Key/Unique Key).',
            sourceTable,
            primaryKeys,
            schema
        );
    }

    return {
        ...resultSet,
        sourceTable,
        primaryKeys,
        editKeys: metadata.editKeys,
        schema,
        canEdit: true,
        readOnlyReason: undefined
    };
}

/**
 * Phân tích SQL batch và bổ sung metadata cho Result Sets.
 *
 * Chỉ mapping khi:
 * - analyzeSqlBatch xác nhận mapping an toàn.
 * - Số lượng resultStatements khớp số Result Sets.
 * - Statement tương ứng là SELECT.
 *
 * Mọi trường hợp mapping không an toàn đều chuyển Result Set
 * sang read-only, không đoán mapping bằng SQL splitter.
 */
export async function enrichResultSets(
    config: NamedSqlConfig,
    queryText: string,
    resultSets: QueryResultSet[]
): Promise<QueryResultSet[]> {
    if (!Array.isArray(resultSets) || resultSets.length === 0) {
        return [];
    }

    let analysis: ReturnType<typeof analyzeSqlBatch>;

    try {
        analysis = analyzeSqlBatch(queryText);
    } catch {
        return resultSets.map(resultSet =>
            createReadOnlyResult(
                resultSet,
                'Không thể phân tích SQL batch để xác định mapping an toàn.'
            )
        );
    }

    if (
        !analysis.isMappingSafe ||
        !Array.isArray(analysis.resultStatements) ||
        analysis.resultStatements.length !== resultSets.length
    ) {
        return resultSets.map(resultSet =>
            createReadOnlyResult(
                resultSet,
                'Không thể xác định mapping SQL statement và Result Set một cách an toàn.'
            )
        );
    }

    const metadataCache = new Map<
        string,
        Promise<{
            primaryKeys: string[];
            editKeys: string[];
            schema: ColumnSchema[];
        }>
    >();

    const enriched: QueryResultSet[] = [];

    for (let index = 0; index < resultSets.length; index++) {
        const resultSet = resultSets[index];
        const statementInfo = analysis.resultStatements[index];

        if (!statementInfo || statementInfo.kind !== 'select') {
            enriched.push(
                createReadOnlyResult(
                    resultSet,
                    'Statement tương ứng không phải SELECT.'
                )
            );

            continue;
        }

        try {
            const result = await enrichSingleResultSet(
                config,
                resultSet,
                statementInfo.text,
                metadataCache
            );

            enriched.push(result);
        } catch (error) {
            const message = error instanceof Error
                ? error.message
                : String(error);

            enriched.push(
                createReadOnlyResult(
                    resultSet,
                    `Lỗi phân tích metadata: ${message}`
                )
            );
        }
    }

    return enriched;
}
