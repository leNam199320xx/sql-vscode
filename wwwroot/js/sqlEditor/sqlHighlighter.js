
/**
 * SQL Highlighter
 *
 * Dependencies:
 * - tokenizeSql() from sqlLexer.js
 * - escapeHtmlClient() from stateAndHelpers.js
 *
 * CSS compatibility:
 * - kw-clause
 * - kw-func
 * - kw-op
 * - kw-str
 * - kw-num
 * - kw-cmt
 *
 * Public API:
 * - highlightSqlText()
 * - syncSqlHighlight()
 * - syncSqlScroll()
 */

const SQL_HIGHLIGHT_KEYWORDS = new Set([
    'SELECT', 'TOP', 'DISTINCT', 'FROM', 'WHERE',
    'AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'LIKE',
    'BETWEEN', 'EXISTS',

    'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET',
    'DELETE',

    'CREATE', 'ALTER', 'DROP', 'TABLE', 'VIEW',
    'PROCEDURE', 'FUNCTION', 'INDEX', 'DATABASE',

    'PRIMARY', 'FOREIGN', 'KEY', 'REFERENCES',
    'CONSTRAINT', 'UNIQUE', 'CHECK', 'DEFAULT',
    'IDENTITY',

    'INNER', 'LEFT', 'RIGHT', 'FULL', 'OUTER',
    'CROSS', 'JOIN', 'ON',

    'UNION', 'ALL', 'INTERSECT', 'EXCEPT',

    'ORDER', 'BY', 'GROUP', 'HAVING', 'ASC', 'DESC',

    'AS', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END',

    'WITH', 'RECURSIVE',

    'BEGIN', 'TRANSACTION', 'COMMIT', 'ROLLBACK',
    'TRY', 'CATCH', 'THROW', 'RETURN',

    'DECLARE', 'EXEC', 'EXECUTE', 'PRINT',

    'GO', 'USE', 'GRANT', 'DENY', 'REVOKE',

    'CAST', 'CONVERT', 'COLLATE',

    'OVER', 'PARTITION', 'ROWS', 'RANGE',
    'UNBOUNDED', 'PRECEDING', 'FOLLOWING',
    'CURRENT', 'ROW'
]);

const SQL_HIGHLIGHT_FUNCTIONS = new Set([
    'COUNT', 'SUM', 'AVG', 'MIN', 'MAX',

    'GETDATE', 'GETUTCDATE', 'SYSDATETIME',
    'SYSUTCDATETIME',

    'DATEADD', 'DATEDIFF', 'DATEDIFF_BIG',
    'DATEPART', 'DATENAME', 'YEAR', 'MONTH', 'DAY',

    'ISNULL', 'COALESCE', 'NULLIF',

    'CAST', 'CONVERT', 'TRY_CAST', 'TRY_CONVERT',
    'PARSE', 'TRY_PARSE',

    'LEN', 'DATALENGTH', 'LEFT', 'RIGHT',
    'SUBSTRING', 'CHARINDEX', 'PATINDEX',
    'REPLACE', 'STUFF', 'LTRIM', 'RTRIM',
    'TRIM', 'UPPER', 'LOWER',

    'ROUND', 'ABS', 'CEILING', 'FLOOR',
    'POWER', 'SQRT',

    'ROW_NUMBER', 'RANK', 'DENSE_RANK',
    'NTILE', 'LAG', 'LEAD',

    'NEWID', 'NEWSEQUENTIALID', 'SCOPE_IDENTITY',
    'IDENT_CURRENT', 'IDENT_SEED', 'IDENT_INCR',

    'JSON_VALUE', 'JSON_QUERY', 'JSON_MODIFY',
    'OPENJSON',

    'STRING_AGG', 'STRING_SPLIT',
    'CONCAT', 'CONCAT_WS',

    'IIF', 'CHOOSE', 'FORMAT'
]);

const SQL_HIGHLIGHT_OPERATORS = new Set([
    'AND', 'OR', 'NOT', 'IN', 'IS',
    'LIKE', 'BETWEEN', 'EXISTS',
    'ALL', 'ANY', 'SOME'
]);

/**
 * Escape HTML safely.
 */
function escapeSqlHighlightHtml(value) {
    if (typeof escapeHtmlClient === 'function') {
        return escapeHtmlClient(String(value));
    }

    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Create highlighted span.
 *
 * Only use CSS classes already defined in grid.css.
 */
function wrapSqlHighlight(type, value) {
    return `<span class="kw-${type}">${escapeSqlHighlightHtml(value)}</span>`;
}

/**
 * Highlight SQL code segments.
 *
 * Strings and comments are handled separately by the lexer.
 */
function highlightSqlCodeSegment(source) {
    if (!source) {
        return '';
    }

    const tokenRegex =
        /\b[A-Za-z_][A-Za-z0-9_$#]*\b|\b\d+(?:\.\d+)?\b/g;

    let result = '';
    let lastIndex = 0;
    let match;

    while ((match = tokenRegex.exec(source)) !== null) {
        const token = match[0];
        const start = match.index;
        const end = start + token.length;
        const upper = token.toUpperCase();

        result += escapeSqlHighlightHtml(
            source.slice(lastIndex, start)
        );

        if (/^\d/.test(token)) {
            result += wrapSqlHighlight('num', token);
        } else {
            const remaining = source.slice(end);

            const isFunctionCall =
                /^\s*\(/.test(remaining);

            if (
                isFunctionCall &&
                SQL_HIGHLIGHT_FUNCTIONS.has(upper)
            ) {
                result += wrapSqlHighlight('func', token);
            } else if (
                SQL_HIGHLIGHT_OPERATORS.has(upper)
            ) {
                result += wrapSqlHighlight('op', token);
            } else if (
                SQL_HIGHLIGHT_KEYWORDS.has(upper)
            ) {
                result += wrapSqlHighlight('clause', token);
            } else {
                result += escapeSqlHighlightHtml(token);
            }
        }

        lastIndex = end;
    }

    result += escapeSqlHighlightHtml(
        source.slice(lastIndex)
    );

    return result;
}

/**
 * Highlight complete SQL text.
 *
 * Preserve this function name for existing callers.
 */
function highlightSqlText(sql) {
    const source = String(sql || '');

    if (typeof tokenizeSql !== 'function') {
        return escapeSqlHighlightHtml(source);
    }

    const tokens = tokenizeSql(source);

    let result = '';

    for (const token of tokens) {
        switch (token.type) {
            case 'string':
                result += wrapSqlHighlight(
                    'str',
                    token.value
                );
                break;

            case 'line-comment':
            case 'block-comment':
                result += wrapSqlHighlight(
                    'cmt',
                    token.value
                );
                break;

            case 'bracket-identifier':
            case 'quoted-identifier':
                result += escapeSqlHighlightHtml(
                    token.value
                );
                break;

            case 'code':
            default:
                result += highlightSqlCodeSegment(
                    token.value
                );
                break;
        }
    }

    // Preserve the final visual line when SQL ends with newline.
    if (source.endsWith('\n')) {
        result += ' ';
    }

    return result;
}

/**
 * Synchronize textarea content with syntax backdrop.
 */
function syncSqlHighlight() {
    const textarea = document.getElementById(
        'sqlCommandInput'
    );

    const backdrop = document.getElementById(
        'sqlBackdrop'
    );

    if (!textarea || !backdrop) {
        return;
    }

    backdrop.innerHTML = highlightSqlText(
        textarea.value
    );

    syncSqlScroll();

    if (typeof triggerAutocomplete === 'function') {
        triggerAutocomplete();
    }
}

/**
 * Synchronize textarea and backdrop scrolling.
 */
function syncSqlScroll() {
    const textarea = document.getElementById(
        'sqlCommandInput'
    );

    const backdrop = document.getElementById(
        'sqlBackdrop'
    );

    if (!textarea || !backdrop) {
        return;
    }

    backdrop.scrollTop = textarea.scrollTop;
    backdrop.scrollLeft = textarea.scrollLeft;
}
