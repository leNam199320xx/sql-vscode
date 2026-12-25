/**
 * SQL Formatter
 *
 * Phụ thuộc:
 * - sqlLexer.js
 *
 * Hàm public:
 * - formatSqlText(sql)
 *
 * Nguyên tắc:
 * - Không thay đổi string, comment, bracket identifier.
 * - Nhận diện CASE/END và BEGIN/END riêng biệt.
 * - Hỗ trợ các cụm từ khóa SQL nhiều từ.
 */

function getSqlFormatTokens(sql) {
    const sourceTokens = tokenizeSql(String(sql || ''));
    const result = [];

    sourceTokens.forEach(function (token) {
        if (token.type !== 'code') {
            result.push({
                type: token.type,
                value: token.value
            });
            return;
        }

        const text = token.value;
        let i = 0;

        while (i < text.length) {
            const start = i;
            const char = text[i];

            if (/\s/.test(char)) {
                while (i < text.length && /\s/.test(text[i])) {
                    i++;
                }

                result.push({
                    type: 'space',
                    value: text.slice(start, i)
                });

                continue;
            }

            if (/[a-zA-Z_@#$]/.test(char)) {
                i++;

                while (
                    i < text.length &&
                    /[a-zA-Z0-9_@#$]/.test(text[i])
                ) {
                    i++;
                }

                result.push({
                    type: 'word',
                    value: text.slice(start, i)
                });

                continue;
            }

            if (/[0-9]/.test(char)) {
                i++;

                while (
                    i < text.length &&
                    /[0-9.]/.test(text[i])
                ) {
                    i++;
                }

                result.push({
                    type: 'number',
                    value: text.slice(start, i)
                });

                continue;
            }

            const twoChars = text.slice(i, i + 2);

            if (
                twoChars === '>=' ||
                twoChars === '<=' ||
                twoChars === '<>' ||
                twoChars === '!=' ||
                twoChars === '||' ||
                twoChars === '!<' ||
                twoChars === '!>'
            ) {
                result.push({
                    type: 'operator',
                    value: twoChars
                });

                i += 2;
                continue;
            }

            result.push({
                type: 'symbol',
                value: char
            });

            i++;
        }
    });

    return result;
}

function getSqlFormatPhrase(tokens, start, phrase) {
    const words = phrase.split(/\s+/);
    let index = start;

    for (let i = 0; i < words.length; i++) {
        while (
            index < tokens.length &&
            tokens[index].type === 'space'
        ) {
            index++;
        }

        if (
            index >= tokens.length ||
            tokens[index].type !== 'word' ||
            tokens[index].value.toUpperCase() !== words[i]
        ) {
            return null;
        }

        index++;
    }

    return {
        end: index,
        value: words.join(' ')
    };
}

function formatSqlText(sql) {
    if (typeof tokenizeSql !== 'function') {
        return String(sql || '');
    }

    const tokens = getSqlFormatTokens(sql);

    if (!tokens.length) {
        return '';
    }

    const clauses = [
        'GROUP BY',
        'ORDER BY',
        'PARTITION BY',
        'UNION ALL',
        'UNION',
        'EXCEPT',
        'INTERSECT',
        'LEFT OUTER JOIN',
        'RIGHT OUTER JOIN',
        'FULL OUTER JOIN',
        'LEFT JOIN',
        'RIGHT JOIN',
        'FULL JOIN',
        'INNER JOIN',
        'CROSS JOIN',
        'OUTER APPLY',
        'CROSS APPLY',
        'INSERT INTO',
        'DELETE FROM',
        'UPDATE',
        'SELECT',
        'FROM',
        'WHERE',
        'HAVING',
        'ON',
        'SET',
        'VALUES',
        'WHEN',
        'ELSE'
    ];

    let lines = [];
    let line = '';
    let indent = 0;
    let parenDepth = 0;
    let caseDepth = 0;
    let beginDepth = 0;
    let selectIndent = 0;

    function indentation() {
        return '    '.repeat(Math.max(0, indent));
    }

    function trimLine() {
        line = line.replace(/\s+$/, '');
    }

    function newLine() {
        trimLine();

        if (line.trim()) {
            lines.push(line);
        }

        line = '';
    }

    function write(value, addSpace) {
        if (!value) {
            return;
        }

        if (!line) {
            line = indentation() + value;
            return;
        }

        if (addSpace && !/\s$/.test(line)) {
            line += ' ';
        }

        line += value;
    }

    function previousCharacter() {
        const value = line.trimEnd();
        return value.length
            ? value[value.length - 1]
            : '';
    }

    function previousWord() {
        const match = line.match(/([a-zA-Z_@#$][a-zA-Z0-9_@#$]*)\s*$/);
        return match ? match[1].toUpperCase() : '';
    }

    function formatClause(value) {
        newLine();

        if (value === 'SELECT') {
            indent = Math.max(0, parenDepth);
            write('SELECT', false);
            selectIndent = indent + 1;
            indent = selectIndent;
            newLine();
            return;
        }

        if (
            value === 'FROM' ||
            value === 'WHERE' ||
            value === 'GROUP BY' ||
            value === 'ORDER BY' ||
            value === 'HAVING' ||
            value === 'UNION' ||
            value === 'UNION ALL' ||
            value === 'EXCEPT' ||
            value === 'INTERSECT'
        ) {
            indent = Math.max(0, parenDepth);
        }

        if (
            value.indexOf('JOIN') !== -1 ||
            value === 'OUTER APPLY' ||
            value === 'CROSS APPLY'
        ) {
            indent = Math.max(0, parenDepth);
        }

        write(value, false);

        if (
            value === 'FROM' ||
            value === 'WHERE' ||
            value === 'GROUP BY' ||
            value === 'ORDER BY' ||
            value === 'HAVING' ||
            value.indexOf('JOIN') !== -1 ||
            value === 'ON' ||
            value === 'SET' ||
            value === 'VALUES' ||
            value === 'INSERT INTO' ||
            value === 'UPDATE' ||
            value === 'DELETE FROM' ||
            value === 'UNION' ||
            value === 'UNION ALL' ||
            value === 'EXCEPT' ||
            value === 'INTERSECT'
        ) {
            indent = Math.max(0, parenDepth) + 1;
            newLine();
        }
    }

    for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];
        const value = token.value;

        if (token.type === 'space') {
            continue;
        }

        // Giữ nguyên string và identifier.
        if (
            token.type === 'string' ||
            token.type === 'bracket-identifier' ||
            token.type === 'quoted-identifier'
        ) {
            write(value, true);
            continue;
        }

        // Giữ comment nguyên văn và tách khỏi câu lệnh.
        if (
            token.type === 'line-comment' ||
            token.type === 'block-comment'
        ) {
            if (line.trim()) {
                newLine();
            }

            write(value, false);
            newLine();
            continue;
        }

        // Nhận diện các cụm từ khóa nhiều từ.
        if (token.type === 'word') {
            let matchedClause = null;

            for (let j = 0; j < clauses.length; j++) {
                const match = getSqlFormatPhrase(
                    tokens,
                    i,
                    clauses[j]
                );

                if (match) {
                    matchedClause = match;
                    break;
                }
            }

            if (matchedClause) {
                formatClause(matchedClause.value);
                i = matchedClause.end - 1;
                continue;
            }

            const keyword = value.toUpperCase();

            if (keyword === 'CASE') {
                write('CASE', true);
                caseDepth++;
                indent++;
                newLine();
                continue;
            }

            if (keyword === 'BEGIN') {
                newLine();
                write('BEGIN', false);
                beginDepth++;
                indent++;
                newLine();
                continue;
            }

            if (keyword === 'END') {
                if (caseDepth > 0) {
                    caseDepth--;
                    indent = Math.max(0, indent - 1);
                    newLine();
                    write('END', false);
                } else if (beginDepth > 0) {
                    beginDepth--;
                    indent = Math.max(0, indent - 1);
                    newLine();
                    write('END', false);
                } else {
                    write('END', true);
                }

                continue;
            }

            if (keyword === 'THEN') {
                write('THEN', true);
                indent++;
                newLine();
                continue;
            }

            if (keyword === 'AND' || keyword === 'OR') {
                newLine();
                write(keyword, false);
                indent++;
                newLine();
                continue;
            }

            write(value, true);
            continue;
        }

        if (token.type === 'number') {
            write(value, true);
            continue;
        }

        // Dấu ngoặc mở.
        if (value === '(') {
            const prev = previousWord();

            const noSpaceBefore = [
                'IN',
                'EXISTS',
                'VALUES',
                'AS',
                'OVER',
                'ON'
            ];

            write(
                '(',
                !prev || noSpaceBefore.indexOf(prev) !== -1
            );

            parenDepth++;
            continue;
        }

        // Dấu ngoặc đóng.
        if (value === ')') {
            trimLine();
            write(')', false);
            parenDepth = Math.max(0, parenDepth - 1);
            continue;
        }

        // Dấu phẩy.
        if (value === ',') {
            trimLine();
            write(',', false);

            if (parenDepth === 0) {
                newLine();
            } else {
                line += ' ';
            }

            continue;
        }

        // Dấu chấm truy cập bảng/cột.
        if (value === '.') {
            trimLine();
            write('.', false);
            continue;
        }

        // Dấu chấm phẩy kết thúc câu lệnh.
        if (value === ';') {
            trimLine();
            write(';', false);
            newLine();
            indent = Math.max(0, parenDepth);
            continue;
        }

        // Toán tử.
        if (
            token.type === 'operator' ||
            [
                '=', '+', '-', '*', '/', '%',
                '<', '>', '!'
            ].indexOf(value) !== -1
        ) {
            write(value, true);
            line += ' ';
            continue;
        }

        // Hai chấm và các ký hiệu khác.
        if (value === ':') {
            trimLine();
            write(':', false);
            line += ' ';
            continue;
        }

        write(value, true);
    }

    newLine();

    return lines.join('\n').trim();
}