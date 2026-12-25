
/**
 * SQL Lexer
 *
 * Chia SQL thành các vùng token để Highlighter xử lý.
 *
 * Hỗ trợ:
 * - String: 'text', N'text', escaped quote ''
 * - Line comment: --
 * - Nested block comment
 * - Bracket identifier: [Column Name], escaped ]]
 * - Quoted identifier: "Column Name", escaped ""
 *
 * Không thay đổi nội dung SQL và giữ nguyên vị trí token.
 */

/**
 * Tìm vị trí kết thúc SQL string.
 *
 * start là vị trí dấu nháy đơn mở đầu.
 */
function findSqlStringEnd(text, start) {
    let i = start + 1;

    while (i < text.length) {
        if (text[i] === "'") {
            if (text[i + 1] === "'") {
                i += 2;
                continue;
            }

            return i + 1;
        }

        i++;
    }

    return text.length;
}

/**
 * Tìm vị trí kết thúc bracket identifier.
 *
 * Hỗ trợ escaped closing bracket: ]]
 */
function findSqlBracketIdentifierEnd(text, start) {
    let i = start + 1;

    while (i < text.length) {
        if (text[i] === ']') {
            if (text[i + 1] === ']') {
                i += 2;
                continue;
            }

            return i + 1;
        }

        i++;
    }

    return text.length;
}

/**
 * Tìm vị trí kết thúc quoted identifier.
 *
 * Hỗ trợ escaped double quote: ""
 */
function findSqlQuotedIdentifierEnd(text, start) {
    let i = start + 1;

    while (i < text.length) {
        if (text[i] === '"') {
            if (text[i + 1] === '"') {
                i += 2;
                continue;
            }

            return i + 1;
        }

        i++;
    }

    return text.length;
}

/**
 * Tìm vị trí kết thúc nested block comment.
 *
 * Hỗ trợ nhiều cấp comment lồng nhau.
 */
function findSqlBlockCommentEnd(text, start) {
    let depth = 1;
    let i = start + 2;

    while (i < text.length) {
        if (text[i] === '/' && text[i + 1] === '*') {
            depth++;
            i += 2;
            continue;
        }

        if (text[i] === '*' && text[i + 1] === '/') {
            depth--;
            i += 2;

            if (depth === 0) {
                return i;
            }

            continue;
        }

        i++;
    }

    return text.length;
}

/**
 * Tokenize SQL text.
 *
 * @param {string} text
 * @returns {Array<{
 *   type: string,
 *   value: string,
 *   start: number,
 *   end: number
 * }>}
 */
function tokenizeSql(text) {
    const source = String(text || '');
    const tokens = [];

    let i = 0;
    let codeStart = 0;

    function pushToken(type, start, end) {
        if (end <= start) {
            return;
        }

        tokens.push({
            type,
            value: source.slice(start, end),
            start,
            end
        });
    }

    function flushCode(end) {
        if (end > codeStart) {
            pushToken('code', codeStart, end);
        }
    }

    while (i < source.length) {
        const current = source[i];
        const next = source[i + 1];

        let tokenType = null;
        let tokenEnd = i;

        // Line comment
        if (current === '-' && next === '-') {
            tokenType = 'line-comment';

            tokenEnd = i + 2;

            while (
                tokenEnd < source.length &&
                source[tokenEnd] !== '\n' &&
                source[tokenEnd] !== '\r'
            ) {
                tokenEnd++;
            }
        }

        // Nested block comment
        else if (current === '/' && next === '*') {
            tokenType = 'block-comment';
            tokenEnd = findSqlBlockCommentEnd(source, i);
        }

        // Unicode string: N'text'
        else if (
            (current === 'N' || current === 'n') &&
            next === "'"
        ) {
            tokenType = 'string';
            tokenEnd = findSqlStringEnd(source, i + 1);
        }

        // Regular string
        else if (current === "'") {
            tokenType = 'string';
            tokenEnd = findSqlStringEnd(source, i);
        }

        // Bracket identifier
        else if (current === '[') {
            tokenType = 'bracket-identifier';
            tokenEnd = findSqlBracketIdentifierEnd(source, i);
        }

        // Quoted identifier
        else if (current === '"') {
            tokenType = 'quoted-identifier';
            tokenEnd = findSqlQuotedIdentifierEnd(source, i);
        }

        if (tokenType) {
            flushCode(i);
            pushToken(tokenType, i, tokenEnd);

            i = tokenEnd;
            codeStart = i;
            continue;
        }

        i++;
    }

    flushCode(source.length);

    return tokens;
}
