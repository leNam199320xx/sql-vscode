
/**
 * Các hàm validation dành cho Export.
 *
 * Không thực thi SQL và không phụ thuộc connection pool.
 */

/**
 * Chuẩn hóa tên bảng thành SQL Identifier an toàn.
 *
 * Hỗ trợ:
 * - Users
 * - dbo.Users
 * - [dbo].[Users]
 */
export function quoteExportTableName(tableName: string): string {
    const parts = tableName.split('.');

    if (parts.length < 1 || parts.length > 2) {
        throw new Error('Tên bảng Export không hợp lệ.');
    }

    const quotedParts = parts.map(part => {
        let identifier = part.trim();

        if (!identifier) {
            throw new Error(
                'Tên schema hoặc bảng không được để trống.'
            );
        }

        if (
            identifier.startsWith('[') &&
            identifier.endsWith(']')
        ) {
            identifier = identifier
                .slice(1, -1)
                .replace(/]]/g, ']');
        }

        return `[${identifier.replace(/]/g, ']]')}]`;
    });

    return quotedParts.join('.');
}

/**
 * Kiểm tra câu SQL trước khi Full Query Export.
 *
 * Chỉ chấp nhận một câu SELECT hoặc CTE SELECT.
 * Không chấp nhận DML, nhiều statement hoặc SELECT INTO.
 *
 * Đây là kiểm tra ở mức ứng dụng, không thay thế SQL Server permissions.
 */
export function validateReadOnlySelectQuery(rawQuery: string): string {
    const query = rawQuery
        .replace(/^\s*GO\s*$/gim, ';')
        .trim()
        .replace(/;+$/, '');

    if (!query) {
        throw new Error(
            'Câu SQL Export không được để trống.'
        );
    }

    const topLevelWords: string[] = [];
    const allWords: string[] = [];

    let depth = 0;
    let terminated = false;
    let i = 0;

    while (i < query.length) {
        const ch = query[i];
        const next = query[i + 1];

        if (/\s/.test(ch)) {
            i++;
            continue;
        }

        // Line comment.
        if (ch === '-' && next === '-') {
            i += 2;

            while (i < query.length && query[i] !== '\n') {
                i++;
            }

            continue;
        }

        // Block comment, hỗ trợ lồng nhau.
        if (ch === '/' && next === '*') {
            i += 2;

            let commentDepth = 1;

            while (i < query.length && commentDepth > 0) {
                if (query[i] === '/' && query[i + 1] === '*') {
                    commentDepth++;
                    i += 2;
                } else if (
                    query[i] === '*' &&
                    query[i + 1] === '/'
                ) {
                    commentDepth--;
                    i += 2;
                } else {
                    i++;
                }
            }

            if (commentDepth !== 0) {
                throw new Error(
                    'Comment SQL chưa được đóng.'
                );
            }

            continue;
        }

        if (terminated) {
            throw new Error(
                'Full Query Export chỉ hỗ trợ một câu SQL duy nhất.'
            );
        }

        // String literal.
        if (ch === "'") {
            const start = i;
            i++;

            let closed = false;

            while (i < query.length) {
                if (
                    query[i] === "'" &&
                    query[i + 1] === "'"
                ) {
                    i += 2;
                } else if (query[i] === "'") {
                    i++;
                    closed = true;
                    break;
                } else {
                    i++;
                }
            }

            if (!closed) {
                throw new Error(
                    `String literal SQL chưa đóng tại vị trí ${start}.`
                );
            }

            continue;
        }

        // Quoted identifier.
        if (ch === '"') {
            const start = i;
            i++;

            let closed = false;

            while (i < query.length) {
                if (
                    query[i] === '"' &&
                    query[i + 1] === '"'
                ) {
                    i += 2;
                } else if (query[i] === '"') {
                    i++;
                    closed = true;
                    break;
                } else {
                    i++;
                }
            }

            if (!closed) {
                throw new Error(
                    `Quoted identifier SQL chưa đóng tại vị trí ${start}.`
                );
            }

            continue;
        }

        // Bracket identifier.
        if (ch === '[') {
            const start = i;
            i++;

            let closed = false;

            while (i < query.length) {
                if (
                    query[i] === ']' &&
                    query[i + 1] === ']'
                ) {
                    i += 2;
                } else if (query[i] === ']') {
                    i++;
                    closed = true;
                    break;
                } else {
                    i++;
                }
            }

            if (!closed) {
                throw new Error(
                    `Bracket identifier SQL chưa đóng tại vị trí ${start}.`
                );
            }

            continue;
        }

        if (ch === '(') {
            depth++;
            i++;
            continue;
        }

        if (ch === ')') {
            depth--;

            if (depth < 0) {
                throw new Error(
                    'Cấu trúc ngoặc SQL không hợp lệ.'
                );
            }

            i++;
            continue;
        }

        if (ch === ';') {
            if (depth !== 0) {
                throw new Error(
                    'Dấu phân cách SQL không hợp lệ.'
                );
            }

            terminated = true;
            i++;
            continue;
        }

        // Thu thập keyword.
        if (/[a-zA-Z_]/.test(ch)) {
            const start = i;
            i++;

            while (
                i < query.length &&
                /[a-zA-Z0-9_$#@]/.test(query[i])
            ) {
                i++;
            }

            const word = query
                .slice(start, i)
                .toUpperCase();

            allWords.push(word);

            if (depth === 0) {
                topLevelWords.push(word);
            }

            continue;
        }

        i++;
    }

    if (depth !== 0) {
        throw new Error(
            'Cấu trúc ngoặc SQL không hoàn chỉnh.'
        );
    }

    const firstKeyword = topLevelWords[0];

    let statementType = firstKeyword;

    // Hỗ trợ WITH ... SELECT.
    if (firstKeyword === 'WITH') {
        const statementKeywords = [
            'SELECT',
            'INSERT',
            'UPDATE',
            'DELETE',
            'MERGE'
        ];

        statementType = topLevelWords
            .slice(1)
            .find(word => statementKeywords.includes(word)) || '';
    }

    if (statementType !== 'SELECT') {
        throw new Error(
            'Full Query Export chỉ hỗ trợ SELECT hoặc CTE SELECT.'
        );
    }

    if (allWords.includes('INTO')) {
        throw new Error(
            'Không hỗ trợ SELECT INTO trong Full Export.'
        );
    }

    return query;
}
