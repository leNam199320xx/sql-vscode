
export type SqlStatementKind =
    | 'select'
    | 'non-result'
    | 'unknown';

export interface SqlStatementDescriptor {
    index: number;
    text: string;
    kind: SqlStatementKind;
    command: string;
}

export interface SqlBatchAnalysis {
    statements: SqlStatementDescriptor[];
    resultStatements: SqlStatementDescriptor[];
    isMappingSafe: boolean;
    reason?: string;
}

/**
 * Chuẩn hóa GO thành statement separator.
 *
 * Giữ hành vi tương thích với queryService.ts hiện tại.
 */
function normalizeBatchForAnalysis(query: string): string {
    return query
        .replace(/^\s*GO\s*$/gim, ';');
}

/**
 * Tách SQL batch thành các statement.
 *
 * Hỗ trợ:
 * - Single quotes và escaped single quotes.
 * - Double quotes và escaped double quotes.
 * - Bracket identifiers.
 * - Line comments.
 * - Block comments lồng nhau.
 *
 * Dấu ; bên trong string/comment/identifier không được
 * xem là statement separator.
 */


export function splitSqlStatements(query: string): string[] {
    const source = normalizeBatchForAnalysis(query);

    const statements: string[] = [];

    let start = 0;
    let i = 0;

    let depth = 0;
    let blockDepth = 0;

    let inSingleQuote = false;
    let inDoubleQuote = false;
    let inBracket = false;
    let inLineComment = false;

    let lineHasCode = false;

    while (i < source.length) {
        const ch = source[i];
        const next = source[i + 1];

        // Kết thúc comment dòng
        if (inLineComment) {
            if (ch === '\n' || ch === '\r') {
                inLineComment = false;
                lineHasCode = false;
            }

            i++;
            continue;
        }

        // Block comment, hỗ trợ comment lồng nhau
        if (blockDepth > 0) {
            if (ch === '/' && next === '*') {
                blockDepth++;
                i += 2;
                continue;
            }

            if (ch === '*' && next === '/') {
                blockDepth--;
                i += 2;
                continue;
            }

            if (ch === '\n' || ch === '\r') {
                lineHasCode = false;
            }

            i++;
            continue;
        }

        // Chuỗi đơn
        if (inSingleQuote) {
            if (ch === "'" && next === "'") {
                i += 2;
                continue;
            }

            if (ch === "'") {
                inSingleQuote = false;
            }

            i++;
            continue;
        }

        // Chuỗi kép
        if (inDoubleQuote) {
            if (ch === '"' && next === '"') {
                i += 2;
                continue;
            }

            if (ch === '"') {
                inDoubleQuote = false;
            }

            i++;
            continue;
        }

        // Tên bảng/cột trong []
        if (inBracket) {
            if (ch === ']' && next === ']') {
                i += 2;
                continue;
            }

            if (ch === ']') {
                inBracket = false;
            }

            i++;
            continue;
        }

        // Bỏ qua khoảng trắng đầu dòng
        if (ch === '\n' || ch === '\r') {
            lineHasCode = false;
            i++;
            continue;
        }

        // Nhận diện comment trước khi nhận diện câu SQL
        if (ch === '-' && next === '-') {
            inLineComment = true;
            i += 2;
            continue;
        }

        if (ch === '/' && next === '*') {
            blockDepth = 1;
            i += 2;
            continue;
        }

        // Nhận diện câu SELECT mới ở đầu dòng.
        // Chỉ khi không nằm trong chuỗi, comment hoặc subquery.
        if (
            !lineHasCode &&
            depth === 0 &&
            /^SELECT\b/i.test(source.slice(i))
        ) {
            const currentStatement = source
                .slice(start, i)
                .trim();

            if (/^SELECT\b/i.test(currentStatement)) {
                statements.push(currentStatement);
                start = i;
            }
        }

        // Nhận diện chuỗi và identifier
        if (ch === "'") {
            inSingleQuote = true;
            lineHasCode = true;
            i++;
            continue;
        }

        if (ch === '"') {
            inDoubleQuote = true;
            lineHasCode = true;
            i++;
            continue;
        }

        if (ch === '[') {
            inBracket = true;
            lineHasCode = true;
            i++;
            continue;
        }

        if (ch === '(') {
            depth++;
            lineHasCode = true;
            i++;
            continue;
        }

        if (ch === ')') {
            depth = Math.max(0, depth - 1);
            lineHasCode = true;
            i++;
            continue;
        }

        if (ch === ';' && depth === 0) {
            const statement = source.slice(start, i).trim();

            if (statement) {
                statements.push(statement);
            }

            start = i + 1;
            lineHasCode = true;
            i++;
            continue;
        }

        if (!/\s/.test(ch)) {
            lineHasCode = true;
        }

        i++;
    }

    const remaining = source.slice(start).trim();

    if (remaining) {
        statements.push(remaining);
    }

    return statements;
}


/**
 * Che comment và string literal.
 *
 * Giữ lại tên trong bracket identifier để phục vụ
 * phân tích tên bảng và cột.
 */
function maskSqlCommentsAndStrings(query: string): string {
    const chars = query.split('');

    let i = 0;
    let blockDepth = 0;

    let inSingleQuote = false;
    let inDoubleQuote = false;
    let inLineComment = false;

    const mask = (index: number) => {
        if (
            chars[index] !== '\n' &&
            chars[index] !== '\r'
        ) {
            chars[index] = ' ';
        }
    };

    while (i < chars.length) {
        const ch = chars[i];
        const next = chars[i + 1];

        if (inLineComment) {
            if (ch === '\n' || ch === '\r') {
                inLineComment = false;
            } else {
                mask(i);
            }

            i++;
            continue;
        }

        if (blockDepth > 0) {
            mask(i);

            if (ch === '/' && next === '*') {
                mask(i + 1);
                blockDepth++;
                i += 2;
                continue;
            }

            if (ch === '*' && next === '/') {
                mask(i + 1);
                blockDepth--;
                i += 2;
                continue;
            }

            i++;
            continue;
        }

        if (inSingleQuote) {
            mask(i);

            if (ch === "'" && next === "'") {
                mask(i + 1);
                i += 2;
                continue;
            }

            if (ch === "'") {
                inSingleQuote = false;
            }

            i++;
            continue;
        }

        if (inDoubleQuote) {
            mask(i);

            if (ch === '"' && next === '"') {
                mask(i + 1);
                i += 2;
                continue;
            }

            if (ch === '"') {
                inDoubleQuote = false;
            }

            i++;
            continue;
        }

        if (ch === '-' && next === '-') {
            mask(i);
            mask(i + 1);
            inLineComment = true;
            i += 2;
            continue;
        }

        if (ch === '/' && next === '*') {
            mask(i);
            mask(i + 1);
            blockDepth = 1;
            i += 2;
            continue;
        }

        if (ch === "'") {
            mask(i);
            inSingleQuote = true;
            i++;
            continue;
        }

        if (ch === '"') {
            mask(i);
            inDoubleQuote = true;
            i++;
            continue;
        }

        i++;
    }

    return chars.join('');
}

/**
 * Lấy keyword ở cấp ngoài cùng.
 *
 * Keyword bên trong:
 * - Subquery
 * - CTE body
 * - Function arguments
 *
 * Không được tính là statement chính.
 */
function getTopLevelWords(query: string): string[] {
    const masked = maskSqlCommentsAndStrings(query);

    const words: string[] = [];

    let depth = 0;
    let i = 0;

    while (i < masked.length) {
        const ch = masked[i];

        if (ch === '[') {
            i++;

            while (i < masked.length) {
                if (masked[i] === ']' && masked[i + 1] === ']') {
                    i += 2;
                    continue;
                }

                if (masked[i] === ']') {
                    i++;
                    break;
                }

                i++;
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
            i++;
            continue;
        }

        if (/[A-Za-z_]/.test(ch)) {
            const start = i++;

            while (
                i < masked.length &&
                /[A-Za-z0-9_$#@]/.test(masked[i])
            ) {
                i++;
            }

            if (depth === 0) {
                words.push(
                    masked.slice(start, i).toUpperCase()
                );
            }

            continue;
        }

        i++;
    }

    return words;
}

/**
 * Xác định statement chính.
 *
 * WITH ... SELECT:
 * Keyword SELECT ở cấp ngoài cùng sẽ được nhận diện.
 */
function getStatementCommand(query: string): string {
    const words = getTopLevelWords(query);

    if (words.length === 0) {
        return '';
    }

    if (words[0] === 'WITH') {
        const supportedCommands = [
            'SELECT',
            'INSERT',
            'UPDATE',
            'DELETE',
            'MERGE'
        ];

        return words
            .slice(1)
            .find(word => supportedCommands.includes(word)) || '';
    }

    return words[0];
}

/**
 * Chỉ chấp nhận một số statement chắc chắn không tạo Result Set.
 *
 * Các loại khác được đánh dấu unknown để tránh ánh xạ sai.
 */
function isKnownNonResultStatement(
    statement: string,
    command: string
): boolean {
    const masked = maskSqlCommentsAndStrings(statement).trim();

    // DECLARE thông thường không tạo Result Set.
    if (command === 'DECLARE') {
        return true;
    }

    // SET NOCOUNT ON/OFF không tạo Result Set.
    if (/^SET\s+NOCOUNT\s+(ON|OFF)\s*$/i.test(masked)) {
        return true;
    }

    return false;
}

/**
 * Phân tích toàn bộ SQL batch.
 *
 * Mapping an toàn khi:
 * - Mọi statement đều được nhận diện.
 * - Chỉ có SELECT và known non-result statements.
 * - Không có DML, EXEC, DDL hoặc câu lệnh không xác định.
 */
export function analyzeSqlBatch(
    query: string
): SqlBatchAnalysis {
    const texts = splitSqlStatements(query);

    if (texts.length === 0) {
        return {
            statements: [],
            resultStatements: [],
            isMappingSafe: false,
            reason: 'Không tìm thấy SQL statement hợp lệ.'
        };
    }

    const statements: SqlStatementDescriptor[] = [];

    let unsafeReason: string | undefined;

    texts.forEach((text, index) => {
        const command = getStatementCommand(text);

        let kind: SqlStatementKind = 'unknown';

        if (command === 'SELECT') {
            const words = getTopLevelWords(text);

            // SELECT INTO có thể tạo bảng và thay đổi database.
            if (words.includes('INTO')) {
                kind = 'unknown';

                unsafeReason ||= (
                    'Batch chứa SELECT INTO, không thể xác định Result Set an toàn.'
                );
            } else {
                kind = 'select';
            }
        } else if (isKnownNonResultStatement(text, command)) {
            kind = 'non-result';
        } else {
            kind = 'unknown';

            unsafeReason ||= (
                `Statement ${index + 1} (${command || 'UNKNOWN'}) không thuộc nhóm được ánh xạ an toàn.`
            );
        }

        statements.push({
            index,
            text,
            kind,
            command
        });
    });

    const resultStatements = statements.filter(
        statement => statement.kind === 'select'
    );

    const hasUnknownStatements = statements.some(
        statement => statement.kind === 'unknown'
    );

    return {
        statements,
        resultStatements,
        isMappingSafe: !hasUnknownStatements,
        reason: unsafeReason
    };
}

/**
 * Tách danh sách projection theo dấu phẩy.
 */
function splitSelectColumns(text: string): string[] {
    const result: string[] = [];

    let start = 0;
    let inBracket = false;

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        const next = text[i + 1];

        if (inBracket) {
            if (ch === ']' && next === ']') {
                i++;
                continue;
            }

            if (ch === ']') {
                inBracket = false;
            }

            continue;
        }

        if (ch === '[') {
            inBracket = true;
            continue;
        }

        if (ch === ',') {
            result.push(text.slice(start, i).trim());
            start = i + 1;
        }
    }

    result.push(text.slice(start).trim());

    return result.filter(Boolean);
}

/**
 * Phân tích nguồn bảng đơn giản.
 *
 * Chỉ phục vụ xác định khả năng CRUD.
 */
export function extractEditableTableSource(
    statement: string
): string | undefined {
    const sql = maskSqlCommentsAndStrings(statement);

    if (!/^\s*SELECT\b/i.test(sql)) {
        return undefined;
    }

    const topLevelWords = getTopLevelWords(sql);
    const unsupportedWords = new Set([
        'JOIN',
        'APPLY',
        'UNION',
        'INTERSECT',
        'EXCEPT',
        'HAVING',
        'PIVOT',
        'UNPIVOT',
        'DISTINCT',
        'INTO'
    ]);

    if (
        topLevelWords.some(word => unsupportedWords.has(word)) ||
        topLevelWords.some((word, index) =>
            word === 'GROUP' && topLevelWords[index + 1] === 'BY'
        )
    ) {
        return undefined;
    }

    const identifier =
        String.raw`(?:\[(?:[^\]]|\]\])+\]|[a-zA-Z_][a-zA-Z0-9_$#@]*)`;

    const selectRegex = new RegExp(
        String.raw`^\s*SELECT\s+(?:TOP\s*(?:\(\s*\d+\s*\)|\d+)\s+)?([\s\S]+?)\s+FROM\s+([\s\S]+)$`,
        'i'
    );

    const selectMatch = sql.match(selectRegex);

    if (!selectMatch) {
        return undefined;
    }

    const projection = selectMatch[1].trim();
    const fromClause = selectMatch[2].trim();

    if (!projection || !fromClause) {
        return undefined;
    }

    const projectionPattern = new RegExp(
        String.raw`^(?:${identifier}\s*\.\s*)?(?:\*|${identifier})$`,
        'i'
    );

    const selectedColumns = splitSelectColumns(projection);

    if (
        selectedColumns.length === 0 ||
        !selectedColumns.every(column =>
            projectionPattern.test(column)
        )
    ) {
        return undefined;
    }

    const fromTableRegex = new RegExp(
        String.raw`^\s*(${identifier}(?:\s*\.\s*${identifier}){0,2})`,
        'i'
    );

    const fromMatch = fromClause.match(fromTableRegex);

    if (!fromMatch) {
        return undefined;
    }

    return fromMatch[1]
        .replace(/\s*\.\s*/g, '.')
        .trim();
}
