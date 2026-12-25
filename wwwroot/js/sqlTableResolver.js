
/**
 * SQL Table Resolver
 *
 * Nhiệm vụ:
 * - Phân tích các bảng trong FROM và JOIN.
 * - Nhận diện alias.
 * - Hỗ trợ tên bảng thường, schema-qualified,
 *   database.schema.table và bracket identifier.
 * - Bỏ qua string/comment thông qua SQL Lexer.
 *
 * Phụ thuộc:
 * - tokenizeSql() từ sqlLexer.js
 *
 * API:
 * - resolveSqlTableReferences(sqlText)
 */

(function () {
    'use strict';

    const RESERVED_WORDS = new Set([
        'WHERE',
        'JOIN',
        'INNER',
        'LEFT',
        'RIGHT',
        'FULL',
        'OUTER',
        'CROSS',
        'ON',
        'AND',
        'OR',
        'GROUP',
        'ORDER',
        'HAVING',
        'UNION',
        'EXCEPT',
        'INTERSECT',
        'OFFSET',
        'FETCH',
        'FOR',
        'OPTION',
        'WITH',
        'PIVOT',
        'UNPIVOT',
        'APPLY',
        'AS',
        'SET',
        'VALUES',
        'WHEN',
        'THEN',
        'ELSE',
        'END'
    ]);

    function maskSqlNonCode(sqlText) {
        if (typeof tokenizeSql !== 'function') {
            return '';
        }

        const tokens = tokenizeSql(sqlText);
        const chars = sqlText.split('');

        for (const token of tokens) {
            if (
                token.type !== 'string' &&
                token.type !== 'line-comment' &&
                token.type !== 'block-comment'
            ) {
                continue;
            }

            for (
                let i = token.start;
                i < token.end;
                i++
            ) {
                if (
                    chars[i] !== '\n' &&
                    chars[i] !== '\r'
                ) {
                    chars[i] = ' ';
                }
            }
        }

        return chars.join('');
    }

    function normalizeIdentifier(identifier) {
        if (!identifier) {
            return '';
        }

        const value = identifier.trim();

        if (
            value.startsWith('[') &&
            value.endsWith(']')
        ) {
            return value
                .slice(1, -1)
                .replace(/\]\]/g, ']');
        }

        if (
            value.startsWith('"') &&
            value.endsWith('"')
        ) {
            return value
                .slice(1, -1)
                .replace(/""/g, '"');
        }

        return value;
    }

    function getLastTablePart(tableName) {
        const parts = tableName
            .split('.')
            .map(part => normalizeIdentifier(part.trim()));

        return parts[parts.length - 1] || '';
    }

    function normalizeTableName(tableName) {
        return tableName
            .split('.')
            .map(part => normalizeIdentifier(part.trim()))
            .join('.');
    }

    function isReservedWord(value) {
        return RESERVED_WORDS.has(
            normalizeIdentifier(value).toUpperCase()
        );
    }

    /**
     * Phân tích danh sách bảng và alias trong SQL.
     *
     * Ví dụ:
     *
     * FROM dbo.Users u
     * JOIN dbo.Orders AS o ON u.Id = o.UserId
     *
     * Kết quả:
     * {
     *   tables: ['dbo.Users', 'dbo.Orders'],
     *   aliases: {
     *     u: 'dbo.Users',
     *     o: 'dbo.Orders'
     *   },
     *   references: [...]
     * }
     */
    function resolveSqlTableReferences(sqlText) {
        if (
            typeof sqlText !== 'string' ||
            !sqlText.trim()
        ) {
            return {
                tables: [],
                aliases: {},
                references: []
            };
        }

        const maskedSql = maskSqlNonCode(sqlText);

        if (!maskedSql) {
            return {
                tables: [],
                aliases: {},
                references: []
            };
        }

        const identifier =
            '(?:\\[[^\\]]+(?:\\]\\][^\\]]*)*\\]|"(?:""|[^"])*"|[a-zA-Z_#$][a-zA-Z0-9_$#@]*)';

        const tablePattern =
            identifier +
            '(?:\\s*\\.\\s*' +
            identifier +
            '){0,2}';

        const aliasPattern = identifier;

        const declarationRegex = new RegExp(
            '\\b(FROM|JOIN)\\s+(' +
            tablePattern +
            ')(?:\\s+(?:AS\\s+)?(' +
            aliasPattern +
            '))?',
            'gi'
        );

        const tables = [];
        const aliases = {};
        const references = [];

        let match;

        while (
            (match = declarationRegex.exec(maskedSql)) !== null
        ) {
            const keyword = match[1].toUpperCase();

            const rawTableName = match[2]
                .replace(/\s*\.\s*/g, '.')
                .trim();

            const tableName =
                normalizeTableName(rawTableName);

            const rawAlias = match[3]
                ? match[3].trim()
                : '';

            const alias = rawAlias &&
                !isReservedWord(rawAlias)
                ? normalizeIdentifier(rawAlias)
                : getLastTablePart(tableName);

            if (!tableName) {
                continue;
            }

            const normalizedKey = tableName.toLowerCase();

            if (
                !tables.some(
                    item => item.toLowerCase() === normalizedKey
                )
            ) {
                tables.push(tableName);
            }

            if (alias) {
                aliases[alias] = tableName;
            }

            references.push({
                keyword,
                tableName,
                alias,
                start: match.index,
                end: declarationRegex.lastIndex
            });
        }

        return {
            tables,
            aliases,
            references
        };
    }

    // Public API.
    window.resolveSqlTableReferences =
        resolveSqlTableReferences;

})();
