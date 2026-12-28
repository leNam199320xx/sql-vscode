
/**
 * SQL Autocomplete
 *
 * Dependencies:
 * - availableTables
 * - columns
 * - tokenizeSql()
 * - resolveSqlTableReferences()
 * - vscode (from stateAndHelpers.js)
 *
 * DOM:
 * - #sqlCommandInput
 * - #sqlAutocompleteBox
 *
 * Public API:
 * - triggerAutocomplete()
 * - hideAutocomplete()
 * - applyAutocomplete()
 * - moveAutocompleteSelection()
 * - isSqlAutocompleteVisible()
 *
 * Metadata:
 * - Request: getSqlTableMetadata
 * - Response: sqlTableMetadataResult
 */

let sqlAutocompleteItems = [];
let sqlAutocompleteIndex = -1;
let sqlAutocompleteVisible = false;

// Nhãn ngắn hiển thị trước mỗi gợi ý, kèm màu theo loại trong grid.css.
const SQL_AUTOCOMPLETE_KIND_BADGE = {
    table: 'TBL',
    system: 'SYS',
    schema: 'SCH',
    column: 'COL',
    keyword: 'KEY'
};

// Metadata cache: normalized table name -> ColumnSchema[]
const sqlTableMetadataCache = new Map();

// Các bảng đang được yêu cầu metadata.
const sqlMetadataPendingTables = new Set();

// Request đang chờ phản hồi.
const sqlMetadataRequests = new Map();

let sqlMetadataRequestCounter = 0;
let sqlMetadataDebounceTimer = null;

const SQL_METADATA_DEBOUNCE_MS = 180;
const SQL_METADATA_MAX_TABLES = 20;


/* =====================================================
 * EDITOR / DOM
 * ===================================================== */

/**
 * Lấy editor textarea.
 */
function getSqlAutocompleteEditor() {
    return document.getElementById('sqlCommandInput');
}

/**
 * Lấy autocomplete box.
 */
function getSqlAutocompleteBox() {
    return document.getElementById('sqlAutocompleteBox');
}


/* =====================================================
 * IDENTIFIER
 * ===================================================== */

/**
 * Ký tự thuộc identifier SQL.
 */
function isSqlIdentifierChar(char) {
    return Boolean(char) &&
        /[a-zA-Z0-9_$#@]/.test(char);
}

/**
 * Lấy identifier hiện tại.
 *
 * Hỗ trợ:
 * - User
 * - dbo.User
 * - [User]
 * - dbo.[User]
 */
function getSqlCurrentWord(text, cursor) {
    let start = cursor;
    let end = cursor;

    while (
        start > 0 &&
        isSqlIdentifierChar(text[start - 1])
    ) {
        start--;
    }

    while (
        end < text.length &&
        isSqlIdentifierChar(text[end])
    ) {
        end++;
    }

    if (
        start > 0 &&
        text[start - 1] === '['
    ) {
        start--;

        if (
            end < text.length &&
            text[end] === ']'
        ) {
            end++;
        }
    }

    return {
        word: text.slice(start, cursor),
        start,
        end
    };
}

/**
 * Lấy identifier đủ dạng schema.table đang gõ, gồm cả dấu chấm và ngoặc vuông.
 */
function getSqlQualifiedWord(text, cursor) {
    let start = cursor;
    let end = cursor;

    while (
        start > 0 &&
        (
            isSqlIdentifierChar(text[start - 1]) ||
            text[start - 1] === '.' ||
            text[start - 1] === '[' ||
            text[start - 1] === ']'
        )
    ) {
        start--;
    }

    while (
        end < text.length &&
        isSqlIdentifierChar(text[end])
    ) {
        end++;
    }

    return {
        word: text.slice(start, cursor),
        start,
        end
    };
}

/**
 * Chuẩn hóa identifier để so sánh.
 */
function normalizeSqlIdentifier(value) {
    return String(value || '')
        .trim()
        .replace(/\[|\]/g, '')
        .replace(/"/g, '')
        .toLowerCase();
}

/**
 * Chuẩn hóa tên bảng.
 */
function normalizeSqlTableName(value) {
    return normalizeSqlIdentifier(value)
        .replace(/\s*\.\s*/g, '.');
}


/* =====================================================
 * LEXICAL CHECK
 * ===================================================== */

/**
 * Lấy SQL trước cursor.
 */
function getSqlTextBeforeCursor(text, cursor) {
    return text.slice(0, cursor);
}

/**
 * Kiểm tra cursor có nằm trong string/comment không.
 */
function isSqlAutocompleteBlocked(text, cursor) {
    const before = text.slice(0, cursor);

    if (typeof tokenizeSql === 'function') {
        const tokens = tokenizeSql(before);
        const lastToken = tokens[tokens.length - 1];

        if (
            lastToken &&
            (
                lastToken.type === 'string' ||
                lastToken.type === 'line-comment' ||
                lastToken.type === 'block-comment'
            )
        ) {
            return true;
        }
    }

    let inString = false;
    let inBracket = false;
    let inLineComment = false;
    let blockCommentDepth = 0;

    for (let i = 0; i < before.length; i++) {
        const char = before[i];
        const next = before[i + 1];

        if (inLineComment) {
            if (char === '\n') {
                inLineComment = false;
            }

            continue;
        }

        if (blockCommentDepth > 0) {
            if (char === '/' && next === '*') {
                blockCommentDepth++;
                i++;
            } else if (char === '*' && next === '/') {
                blockCommentDepth--;
                i++;
            }

            continue;
        }

        if (inString) {
            if (char === "'") {
                if (next === "'") {
                    i++;
                } else {
                    inString = false;
                }
            }

            continue;
        }

        if (inBracket) {
            if (char === ']') {
                if (next === ']') {
                    i++;
                } else {
                    inBracket = false;
                }
            }

            continue;
        }

        if (char === '-' && next === '-') {
            inLineComment = true;
            i++;
            continue;
        }

        if (char === '/' && next === '*') {
            blockCommentDepth = 1;
            i++;
            continue;
        }

        if (char === "'") {
            inString = true;
            continue;
        }

        if (char === '[') {
            inBracket = true;
        }
    }

    return (
        inString ||
        inBracket ||
        inLineComment ||
        blockCommentDepth > 0
    );
}


/* =====================================================
 * CONTEXT DETECTION
 * ===================================================== */

/**
 * Phân tích context tại cursor.
 *
 * Các context:
 * - table
 * - column
 * - keyword
 * - none
 */
function detectSqlAutocompleteContext(text, cursor) {
    const before = getSqlTextBeforeCursor(text, cursor);

    if (isSqlAutocompleteBlocked(text, cursor)) {
        return {
            type: 'none',
            prefix: '',
            before
        };
    }

    const trimmed = before.trimEnd();
    const current = getSqlCurrentWord(text, cursor);

    // 1. Sau FROM / JOIN / UPDATE / INTO: gợi ý bảng.
    const tableMatch = before.match(
        /\b(?:FROM|JOIN|UPDATE|INTO)\s+((?:[\w$#@]+\.)*(?:\[[^\]]*|[\w$#@]*)?)$/i
    );

    if (tableMatch) {
        return {
            type: 'table',
            prefix: tableMatch[1],
            before
        };
    }

    // 2. Alias.Column hoặc Table.Column.
    const qualifiedColumnMatch = before.match(
        /(?:\[([^\]]+)\]|([\w$#@]+))\s*\.\s*(?:\[([^\]]*)\]|([\w$#@]*))$/
    );

    if (qualifiedColumnMatch) {
        return {
            type: 'column',
            qualifier:
                qualifiedColumnMatch[1] ||
                qualifiedColumnMatch[2] ||
                '',
            prefix:
                qualifiedColumnMatch[3] !== undefined
                    ? qualifiedColumnMatch[3]
                    : qualifiedColumnMatch[4] || '',
            before
        };
    }

    // 3. Tìm mệnh đề gần nhất.
    const clausePattern =
        /\b(SELECT|WHERE|HAVING|ON|AND|OR|SET|ORDER\s+BY|GROUP\s+BY|PARTITION\s+BY)\b/gi;

    const clauses = [...before.matchAll(clausePattern)];

    const lastClause = clauses.length
        ? clauses[clauses.length - 1][1]
            .toUpperCase()
            .replace(/\s+/g, ' ')
        : '';

    const columnClauses = new Set([
        'SELECT',
        'WHERE',
        'HAVING',
        'ON',
        'AND',
        'OR',
        'SET',
        'ORDER BY',
        'GROUP BY',
        'PARTITION BY'
    ]);

    if (columnClauses.has(lastClause)) {
        return {
            type: 'column',
            qualifier: '',
            prefix: current.word,
            before,
            clause: lastClause
        };
    }

    // 4. Sau tên bảng hoặc alias: gợi ý keyword.
    // Không dùng regex flag x vì JavaScript không hỗ trợ.
    const tableEndMatch = trimmed.match(
        /\b(?:FROM|JOIN)\s+(?:\[[^\]]+\]|[\w$#@]+)(?:\s*\.\s*(?:\[[^\]]+\]|[\w$#@]+))?(?:\s+(?:AS\s+)?[\w$#@]+)?$/i
    );

    if (tableEndMatch) {
        return {
            type: 'keyword',
            prefix: '',
            before
        };
    }

    return {
        type: 'keyword',
        prefix: current.word,
        before
    };
}


/* =====================================================
 * TABLE LIST
 * ===================================================== */

/**
 * Chuẩn hóa tên bảng từ availableTables.
 */
function getSqlAvailableTableNames() {
    if (!Array.isArray(availableTables)) {
        return [];
    }

    return availableTables
        .map(item => {
            if (typeof item === 'string') {
                return item;
            }

            if (!item || typeof item !== 'object') {
                return '';
            }

            return (
                item.name ||
                item.tableName ||
                item.table ||
                ''
            );
        })
        .filter(Boolean);
}


/* =====================================================
 * TABLE RESOLVER
 * ===================================================== */

/**
 * Phân tích bảng và alias từ SQL.
 *
 * Sử dụng sqlTableResolver.js.
 *
 * Kết quả nội bộ:
 * {
 *   tables: [],
 *   references: [
 *     { table: 'dbo.Users', alias: 'u' }
 *   ]
 * }
 */
function getSqlResolvedTableReferences(sql) {
    if (
        typeof resolveSqlTableReferences !== 'function'
    ) {
        return {
            tables: [],
            references: []
        };
    }

    try {
        const result = resolveSqlTableReferences(sql);

        if (!result || typeof result !== 'object') {
            return {
                tables: [],
                references: []
            };
        }

        let references = [];

        // Ưu tiên references vì đã chứa đầy đủ alias.
        if (
            Array.isArray(result.references) &&
            result.references.length > 0
        ) {
            references = result.references
                .filter(item =>
                    item &&
                    typeof item === 'object'
                )
                .map(item => ({
                    table:
                        item.tableName ||
                        item.table ||
                        item.name ||
                        item.fullTableName ||
                        '',
                    alias: item.alias || ''
                }));
        }

        // Chỉ fallback sang aliases nếu không có references.
        else if (
            result.aliases &&
            typeof result.aliases === 'object' &&
            !Array.isArray(result.aliases)
        ) {
            references = Object.entries(result.aliases)
                .map(([alias, table]) => ({
                    table:
                        typeof table === 'string'
                            ? table
                            : table &&
                                (
                                    table.tableName ||
                                    table.table ||
                                    table.name ||
                                    ''
                                ),
                    alias:
                        table &&
                        typeof table === 'object'
                            ? table.alias || alias
                            : alias
                }));
        }

        // Chỉ fallback sang tables nếu chưa có dữ liệu.
        else if (Array.isArray(result.tables)) {
            references = result.tables.map(table => ({
                table:
                    typeof table === 'string'
                        ? table
                        : table &&
                            (
                                table.tableName ||
                                table.table ||
                                table.name ||
                                ''
                            ),
                alias: ''
            }));
        }

        // Loại bỏ references trùng hoàn toàn.
        const uniqueReferences = [];
        const seen = new Set();

        references.forEach(reference => {
            const table = String(
                reference.table || ''
            ).trim();

            const alias = String(
                reference.alias || ''
            ).trim();

            if (!table) {
                return;
            }

            const key =
                normalizeSqlTableName(table) +
                '|' +
                normalizeSqlIdentifier(alias);

            if (seen.has(key)) {
                return;
            }

            seen.add(key);

            uniqueReferences.push({
                table,
                alias
            });
        });

        return {
            tables: [
                ...new Set(
                    uniqueReferences.map(item => item.table)
                )
            ],
            references: uniqueReferences
        };

    } catch (error) {
        console.error(
            'SQL table resolver error:',
            error
        );

        return {
            tables: [],
            references: []
        };
    }
}


/* =====================================================
 * METADATA REQUEST
 * ===================================================== */

/**
 * Tạo request ID.
 */
function createSqlMetadataRequestId() {
    sqlMetadataRequestCounter++;

    return (
        'sql-metadata-' +
        Date.now() +
        '-' +
        sqlMetadataRequestCounter
    );
}

/**
 * Kiểm tra metadata đã có đủ chưa.
 */
function hasSqlTableMetadata(tableName) {
    return sqlTableMetadataCache.has(
        normalizeSqlTableName(tableName)
    );
}

/**
 * Lấy metadata đã cache.
 */
function getSqlCachedTableMetadata(tableName) {
    return sqlTableMetadataCache.get(
        normalizeSqlTableName(tableName)
    ) || [];
}

/**
 * Gửi yêu cầu metadata cho các bảng còn thiếu.
 *
 * Không yêu cầu lại bảng đang cache hoặc đang pending.
 */
function requestSqlTableMetadata(tableNames) {
    if (
        typeof vscode === 'undefined' ||
        !vscode ||
        typeof vscode.postMessage !== 'function'
    ) {
        return;
    }

    const missingTables = [
        ...new Map(
            (tableNames || [])
                .filter(
                    name =>
                        typeof name === 'string' &&
                        name.trim()
                )
                .map(name => [
                    normalizeSqlTableName(name),
                    name.trim()
                ])
        ).values()
    ]
        .filter(name => {
            const key = normalizeSqlTableName(name);

            return (
                !sqlTableMetadataCache.has(key) &&
                !sqlMetadataPendingTables.has(key)
            );
        })
        .slice(0, SQL_METADATA_MAX_TABLES);

    if (!missingTables.length) {
        return;
    }

    const requestId = createSqlMetadataRequestId();

    const requestKeys = missingTables.map(
        normalizeSqlTableName
    );

    requestKeys.forEach(key => {
        sqlMetadataPendingTables.add(key);
    });

    sqlMetadataRequests.set(requestId, requestKeys);

    try {
        vscode.postMessage({
            command: 'getSqlTableMetadata',
            requestId,
            tables: missingTables
        });
    } catch (error) {
        requestKeys.forEach(key => {
            sqlMetadataPendingTables.delete(key);
        });

        sqlMetadataRequests.delete(requestId);

        console.error(
            'Không thể yêu cầu SQL metadata:',
            error
        );
    }
}

/**
 * Nhận metadata từ extension.
 */
function handleSqlTableMetadataResult(message) {
    if (
        !message ||
        message.command !== 'sqlTableMetadataResult'
    ) {
        return;
    }

    const requestId = String(message.requestId || '');

    const requestKeys =
        sqlMetadataRequests.get(requestId) || [];

    // Chỉ xử lý response thuộc request đang chờ.
    if (!sqlMetadataRequests.has(requestId)) {
        return;
    }

    sqlMetadataRequests.delete(requestId);

    requestKeys.forEach(key => {
        sqlMetadataPendingTables.delete(key);
    });

    const metadata =
        message.metadata &&
        typeof message.metadata === 'object'
            ? message.metadata
            : {};

    Object.entries(metadata).forEach(
        ([tableName, schema]) => {
            if (!Array.isArray(schema)) {
                return;
            }

            sqlTableMetadataCache.set(
                normalizeSqlTableName(tableName),
                schema
            );
        }
    );

    if (message.error) {
        console.warn(
            'Không lấy được SQL metadata:',
            message.error
        );
    }

    // Nếu editor vẫn đang mở, cập nhật gợi ý theo SQL hiện tại.
    const editor = getSqlAutocompleteEditor();

    if (
        editor &&
        document.activeElement === editor &&
        sqlAutocompleteVisible
    ) {
        triggerAutocomplete(true);
    }
}

/**
 * Đăng ký listener nhận metadata.
 *
 * File chỉ được load một lần nên listener chỉ đăng ký một lần.
 */
if (!window.__sqlAutocompleteMetadataListenerRegistered) {
    window.addEventListener('message', event => {
        if (
            event.data &&
            event.data.command === 'sqlTableMetadataResult'
        ) {
            console.log(
                '[SQL Metadata] Webview received:',
                event.data
            );
        }

        handleSqlTableMetadataResult(event.data);
    });

    window.__sqlAutocompleteMetadataListenerRegistered = true;

    console.log('[SQL Metadata] Listener registered');
}
/**
 * Debounce yêu cầu metadata theo SQL hiện tại.
 */
function scheduleSqlTableMetadataRequest(sql) {
    if (sqlMetadataDebounceTimer !== null) {
        clearTimeout(sqlMetadataDebounceTimer);
    }

    sqlMetadataDebounceTimer = setTimeout(() => {
        sqlMetadataDebounceTimer = null;

        const resolved = getSqlResolvedTableReferences(sql);

        requestSqlTableMetadata(resolved.tables);
    }, SQL_METADATA_DEBOUNCE_MS);
}


/* =====================================================
 * COLUMN METADATA
 * ===================================================== */

/**
 * Lấy tên cột từ ColumnSchema.
 */
function getSqlColumnName(item) {
    if (typeof item === 'string') {
        return item;
    }

    if (!item || typeof item !== 'object') {
        return '';
    }

    return (
        item.columnName ||
        item.name ||
        item.column ||
        ''
    );
}

/**
 * Lấy danh sách cột của một bảng.
 */
function getSqlColumnsForTable(tableName) {
    const schema = getSqlCachedTableMetadata(tableName);

    return schema
        .map(getSqlColumnName)
        .filter(Boolean);
}

/**
 * Tìm bảng tương ứng với alias.
 */
function findSqlTableByAlias(references, qualifier) {
    const normalizedQualifier =
        normalizeSqlIdentifier(qualifier);

    if (!normalizedQualifier) {
        return null;
    }

    const reference = references.find(item => {
        const alias = normalizeSqlIdentifier(item.alias);

        const tableName = normalizeSqlIdentifier(
            item.table.split('.').pop()
        );

        return (
            alias === normalizedQualifier ||
            tableName === normalizedQualifier
        );
    });

    return reference || null;
}

/**
 * Lấy toàn bộ cột từ các bảng đang tham chiếu.
 *
 * Loại bỏ cột trùng tên.
 */
function getSqlColumnsFromResolvedTables(references) {
    const result = [];
    const seen = new Set();

    references.forEach(reference => {
        const columnsForTable =
            getSqlColumnsForTable(reference.table);

        columnsForTable.forEach(column => {
            const key = normalizeSqlIdentifier(column);

            if (!key || seen.has(key)) {
                return;
            }

            seen.add(key);
            result.push(column);
        });
    });

    return result;
}

/**
 * Lấy cột cho context hiện tại.
 *
 * alias.column:
 * - Chỉ lấy cột của alias tương ứng.
 *
 * WHERE / ON / GROUP BY / ORDER BY:
 * - Lấy cột của tất cả bảng.
 *
 * Chưa có metadata:
 * - Fallback về columns hiện có.
 */
function getSqlAvailableColumnNames(context, references) {
    const qualifier = context.qualifier || '';

    if (qualifier) {
        const reference = findSqlTableByAlias(
            references,
            qualifier
        );

        if (reference) {
            const tableColumns =
                getSqlColumnsForTable(reference.table);

            if (tableColumns.length) {
                return tableColumns;
            }

            return [];
        }

        // Hỗ trợ schema-qualified table.column.
        const matchingTable = references.find(item => {
            const parts = item.table.split('.');
            const lastPart = parts[parts.length - 1];

            return (
                normalizeSqlIdentifier(lastPart) ===
                normalizeSqlIdentifier(qualifier)
            );
        });

        if (matchingTable) {
            return getSqlColumnsForTable(
                matchingTable.table
            );
        }

        return [];
    }

    const resolvedColumns =
        getSqlColumnsFromResolvedTables(references);

    if (resolvedColumns.length) {
        return resolvedColumns;
    }

    // Fallback tương thích với cơ chế cũ.
    if (!Array.isArray(columns)) {
        return [];
    }

    return columns
        .map(getSqlColumnName)
        .filter(Boolean);
}


/* =====================================================
 * KEYWORDS
 * ===================================================== */

/**
 * SQL keywords.
 */
function getSqlAutocompleteKeywords() {
    return [
        'SELECT',
        'DISTINCT',
        'TOP',
        'FROM',
        'WHERE',
        'AND',
        'OR',
        'NOT',
        'IN',
        'IS NULL',
        'IS NOT NULL',
        'LIKE',
        'BETWEEN',
        'EXISTS',
        'JOIN',
        'INNER JOIN',
        'LEFT JOIN',
        'LEFT OUTER JOIN',
        'RIGHT JOIN',
        'FULL JOIN',
        'CROSS JOIN',
        'ON',
        'GROUP BY',
        'HAVING',
        'ORDER BY',
        'ASC',
        'DESC',
        'UNION',
        'UNION ALL',
        'INSERT INTO',
        'VALUES',
        'UPDATE',
        'SET',
        'DELETE FROM',
        'CREATE TABLE',
        'ALTER TABLE',
        'DROP TABLE',
        'BEGIN TRANSACTION',
        'COMMIT TRANSACTION',
        'ROLLBACK TRANSACTION',
        'CASE',
        'WHEN',
        'THEN',
        'ELSE',
        'END',
        'WITH'
    ];
}


/* =====================================================
 * FILTER
 * ===================================================== */

/**
 * Lọc theo prefix.
 */
function filterSqlAutocompleteItems(items, prefix) {
    const normalizedPrefix = String(prefix || '')
        .replace(/^\[/, '')
        .toLowerCase();

    if (!normalizedPrefix) {
        return items;
    }

    // Xếp hạng: khớp đầu chuỗi trước, sau đó khớp một phần ở bất kỳ vị trí nào.
    const rank = item => {
        const label = String(item.label).replace(/[\[\]]/g, '').toLowerCase();
        const name = label.includes('.') ? label.slice(label.lastIndexOf('.') + 1) : label;

        if (label.startsWith(normalizedPrefix) || name.startsWith(normalizedPrefix)) {
            return 0;
        }

        if (label.includes(normalizedPrefix) || name.includes(normalizedPrefix)) {
            return 1;
        }

        return -1;
    };

    return items
        .map(item => ({ item, rank: rank(item) }))
        .filter(entry => entry.rank >= 0)
        .sort((a, b) => a.rank - b.rank)
        .map(entry => entry.item);
}


/* =====================================================
 * SUGGESTIONS
 * ===================================================== */

/**
 * Lấy suggestions.
 */
function getSqlAutocompleteSuggestions(context, prefix) {
    let items = [];

    switch (context.type) {
        case 'table':
            items = getSqlAvailableTableNames();
            break;

        case 'column': {
            const editor = getSqlAutocompleteEditor();

            const references = editor
                ? getSqlResolvedTableReferences(editor.value)
                    .references
                : [];

            items = getSqlAvailableColumnNames(
                context,
                references
            );

            break;
        }

        case 'keyword':
            items = getSqlAutocompleteKeywords();
            break;

        default:
            return [];
    }

    const suggestions = items.map(item => toSqlSuggestion(item, context.type));

    // Khi chưa gõ schema, gợi ý thêm tên schema (ví dụ dbo, sys).
    if (context.type === 'table' && !String(prefix).includes('.')) {
        const schemas = new Set();

        suggestions.forEach(item => {
            const label = String(item.label);

            if (label.includes('.')) {
                schemas.add(label.slice(0, label.indexOf('.')).replace(/[\[\]]/g, ''));
            }
        });

        schemas.forEach(schema => {
            const isSystem = ['sys', 'information_schema'].includes(schema.toLowerCase());

            suggestions.push({
                label: schema,
                insert: schema + '.',
                kind: isSystem ? 'system' : 'schema',
                replaceQualified: true
            });
        });
    }

    return filterSqlAutocompleteItems(suggestions, prefix).slice(0, 50);
}

/**
 * Chuyển một giá trị gợi ý thô thành object có nhãn loại.
 *
 * - table: tên bảng dạng schema.table, schema sys/INFORMATION_SCHEMA là system.
 * - column: tên cột, thay thế từ đang gõ sau dấu chấm.
 * - keyword: từ khóa SQL.
 */
function toSqlSuggestion(item, type) {
    if (item && typeof item === 'object' && item.label) {
        return item;
    }

    const label = String(item);

    if (type === 'table') {
        const schema = label.includes('.')
            ? label.slice(0, label.indexOf('.')).replace(/[\[\]]/g, '')
            : '';
        const isSystem = ['sys', 'information_schema'].includes(schema.toLowerCase());

        return {
            label,
            insert: label,
            kind: isSystem ? 'system' : 'table',
            replaceQualified: true
        };
    }

    return {
        label,
        insert: label,
        kind: type === 'column' ? 'column' : 'keyword',
        replaceQualified: false
    };
}


/* =====================================================
 * RENDER
 * ===================================================== */

/**
 * Hiển thị autocomplete.
 */
function renderSqlAutocomplete(items) {
    const box = getSqlAutocompleteBox();

    if (!box) {
        return;
    }

    if (!items.length) {
        hideAutocomplete();
        return;
    }

    sqlAutocompleteItems = items;
    sqlAutocompleteIndex = 0;
    sqlAutocompleteVisible = true;

    box.innerHTML = '';

    items.forEach((item, index) => {
        const element = document.createElement('div');

        element.className = 'autocomplete-item';

        if (index === 0) {
            element.classList.add('active');
        }

        const badge = document.createElement('span');
        badge.className = 'ac-kind ac-kind-' + (item.kind || 'keyword');
        badge.textContent = SQL_AUTOCOMPLETE_KIND_BADGE[item.kind] || '';

        const label = document.createElement('span');
        label.className = 'ac-label';
        label.textContent = item.label;

        element.appendChild(badge);
        element.appendChild(label);

        element.addEventListener('mousedown', event => {
            event.preventDefault();
            applyAutocomplete(index);
        });

        box.appendChild(element);
    });

    box.style.display = 'block';
}

/**
 * Cập nhật item đang chọn.
 */
function updateSqlAutocompleteSelection() {
    const box = getSqlAutocompleteBox();

    if (!box) {
        return;
    }

    const elements = box.querySelectorAll(
        '.autocomplete-item'
    );

    elements.forEach((element, index) => {
        element.classList.toggle(
            'active',
            index === sqlAutocompleteIndex
        );
    });

    const activeElement = elements[sqlAutocompleteIndex];

    if (activeElement) {
        activeElement.scrollIntoView({
            block: 'nearest'
        });
    }
}


/* =====================================================
 * NAVIGATION
 * ===================================================== */

/**
 * Di chuyển lựa chọn.
 */
function moveAutocompleteSelection(direction) {
    if (
        !sqlAutocompleteVisible ||
        !sqlAutocompleteItems.length
    ) {
        return false;
    }

    const count = sqlAutocompleteItems.length;

    sqlAutocompleteIndex =
        (sqlAutocompleteIndex + direction + count) % count;

    updateSqlAutocompleteSelection();

    return true;
}

/**
 * Ẩn autocomplete.
 */
function hideAutocomplete() {
    const box = getSqlAutocompleteBox();

    if (box) {
        box.style.display = 'none';
        box.innerHTML = '';
    }

    sqlAutocompleteItems = [];
    sqlAutocompleteIndex = -1;
    sqlAutocompleteVisible = false;
}


/* =====================================================
 * APPLY
 * ===================================================== */

/**
 * Thay identifier hiện tại bằng suggestion.
 */
function applyAutocomplete(index) {
    const editor = getSqlAutocompleteEditor();

    if (!editor) {
        return;
    }

    const selectedIndex =
        typeof index === 'number'
            ? index
            : sqlAutocompleteIndex;

    const selectedItem = sqlAutocompleteItems[selectedIndex];

    if (!selectedItem) {
        return;
    }

    const cursor = editor.selectionStart;
    const text = editor.value;

    // Bảng và schema thay cả tiền tố đã gõ (ví dụ "dbo.Us" -> "dbo.Users").
    // Cột chỉ thay phần sau dấu chấm để giữ alias/bảng phía trước.
    const range = selectedItem.replaceQualified
        ? getSqlQualifiedWord(text, cursor)
        : getSqlCurrentWord(text, cursor);

    const before = text.slice(0, range.start);
    const after = text.slice(range.end);

    const replacement = String(selectedItem.insert);

    editor.value =
        before +
        replacement +
        after;

    const nextCursor = before.length + replacement.length;

    editor.focus();

    editor.setSelectionRange(
        nextCursor,
        nextCursor
    );

    hideAutocomplete();

    if (typeof syncSqlHighlight === 'function') {
        syncSqlHighlight();
    }

    if (typeof saveSqlEditorState === 'function') {
        saveSqlEditorState();
    }
}


/* =====================================================
 * TRIGGER
 * ===================================================== */

/**
 * Kích hoạt autocomplete.
 *
 * force = true:
 * - Hiển thị danh sách dù chưa có prefix.
 *
 * force = false:
 * - Chỉ hiển thị khi có prefix.
 */
function triggerAutocomplete(force = false) {
    const editor = getSqlAutocompleteEditor();

    if (!editor) {
        return;
    }

    if (editor.selectionStart !== editor.selectionEnd) {
        hideAutocomplete();
        return;
    }

    const cursor = editor.selectionStart;
    const text = editor.value;

    const current = getSqlCurrentWord(text, cursor);

    // Yêu cầu metadata theo các bảng trong SQL.
    scheduleSqlTableMetadataRequest(text);

    const context = detectSqlAutocompleteContext(
        text,
        cursor
    );

    if (context.type === 'none') {
        hideAutocomplete();
        return;
    }

    if (!force && !current.word) {
        hideAutocomplete();
        return;
    }

    const prefix = force && context.type === 'keyword'
        ? (context.prefix || '')
        : (
            // Bảng dùng toàn bộ tiền tố (ví dụ "dbo.Us"), không chỉ phần sau dấu chấm.
            context.type === 'table' ||
            (context.type === 'column' && context.qualifier)
                ? context.prefix
                : current.word || context.prefix || ''
        );

    const suggestions = getSqlAutocompleteSuggestions(
        context,
        prefix
    );

    renderSqlAutocomplete(suggestions);
}


/* =====================================================
 * STATUS
 * ===================================================== */

/**
 * Kiểm tra autocomplete đang hiển thị.
 */
function isSqlAutocompleteVisible() {
    return sqlAutocompleteVisible;
}
