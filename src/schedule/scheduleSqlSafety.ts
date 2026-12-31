/**
 * Conservative guard for SQL Scheduler statements.
 *
 * The scheduler intentionally accepts one read-only SELECT statement only.
 * This is a defense-in-depth check, not a replacement for read-only database
 * credentials: database permissions remain the authoritative safety boundary.
 */
export function validateScheduleSelect(sql: string): string {
    const source = String(sql ?? '').trim();
    if (!source) throw new Error('SQL Schedule không được để trống.');

    // Remove comments and string literals while preserving quoted identifiers.
    let clean = '';
    let i = 0;
    while (i < source.length) {
        const ch = source[i];
        const next = source[i + 1];

        if (ch === '-' && next === '-') {
            i += 2;
            while (i < source.length && source[i] !== '\n' && source[i] !== '\r') i++;
            clean += ' ';
            continue;
        }
        if (ch === '/' && next === '*') {
            i += 2;
            let depth = 1;
            while (i < source.length && depth > 0) {
                if (source[i] === '/' && source[i + 1] === '*') { depth++; i += 2; }
                else if (source[i] === '*' && source[i + 1] === '/') { depth--; i += 2; }
                else i++;
            }
            if (depth !== 0) throw new Error('SQL comment chưa được đóng.');
            clean += ' ';
            continue;
        }
        if (ch === "'") {
            i++;
            let closed = false;
            while (i < source.length) {
                if (source[i] === "'" && source[i + 1] === "'") { i += 2; continue; }
                if (source[i] === "'") { i++; closed = true; break; }
                i++;
            }
            if (!closed) throw new Error('SQL string literal chưa được đóng.');
            clean += ' ';
            continue;
        }
        if (ch === '[') {
            i++;
            let closed = false;
            while (i < source.length) {
                if (source[i] === ']' && source[i + 1] === ']') { i += 2; continue; }
                if (source[i] === ']') { i++; closed = true; break; }
                i++;
            }
            if (!closed) throw new Error('SQL bracket identifier chưa được đóng.');
            clean += ' IDENT ';
            continue;
        }
        if (ch === '"') {
            i++;
            let closed = false;
            while (i < source.length) {
                if (source[i] === '"' && source[i + 1] === '"') { i += 2; continue; }
                if (source[i] === '"') { i++; closed = true; break; }
                i++;
            }
            if (!closed) throw new Error('SQL quoted identifier chưa được đóng.');
            clean += ' IDENT ';
            continue;
        }
        if (ch === '`') {
            i++;
            let closed = false;
            while (i < source.length) {
                if (source[i] === '`' && source[i + 1] === '`') { i += 2; continue; }
                if (source[i] === '`') { i++; closed = true; break; }
                i++;
            }
            if (!closed) throw new Error('SQL quoted identifier chưa được đóng.');
            clean += ' IDENT ';
            continue;
        }
        clean += ch;
        i++;
    }

    const normalized = clean.trim();
    const withoutTrailingSemicolon = normalized.replace(/;\s*$/, '').trim();
    if (!withoutTrailingSemicolon || withoutTrailingSemicolon.includes(';')) {
        throw new Error('Schedule chỉ được chứa một câu SELECT; không hỗ trợ nhiều câu lệnh hoặc GO.');
    }

    const tokens = withoutTrailingSemicolon.match(/[A-Za-z_][A-Za-z0-9_$#]*/g) ?? [];
    const upper = tokens.map(token => token.toUpperCase());
    if (upper[0] !== 'SELECT' && upper[0] !== 'WITH') {
        throw new Error('SQL Schedule chỉ cho phép SELECT hoặc WITH ... SELECT.');
    }
    if (!upper.includes('SELECT')) {
        throw new Error('CTE của Schedule phải kết thúc bằng một câu SELECT.');
    }

    const forbidden = new Set([
        'INSERT', 'UPDATE', 'DELETE', 'MERGE', 'UPSERT', 'REPLACE',
        'TRUNCATE', 'DROP', 'ALTER', 'CREATE', 'EXEC', 'EXECUTE',
        'CALL', 'DECLARE', 'SET', 'USE', 'GRANT', 'REVOKE', 'DENY',
        'BACKUP', 'RESTORE', 'DBCC', 'BULK', 'OPENROWSET', 'NOLOCK', 'READUNCOMMITTED', 'READCOMMITTEDLOCK',
        'OPENDATASOURCE', 'OPENQUERY', 'WAITFOR', 'SHUTDOWN', 'RETURN', 'THROW', 'RAISERROR', 'BEGIN', 'COMMIT', 'ROLLBACK', 'TRANSACTION', 'CURSOR',
        'INTO', 'OUTFILE', 'DUMPFILE', 'LOAD_FILE', 'GO'
    ]);
    const blocked = upper.find(token => forbidden.has(token));
    if (blocked) throw new Error(`SQL Schedule không cho phép từ khóa ${blocked}.`);

    if (/\bNEXT\s+VALUE\s+FOR\b/i.test(withoutTrailingSemicolon)) {
        throw new Error('SQL Schedule không cho phép NEXT VALUE FOR vì thao tác này làm thay đổi sequence.');
    }

    if (/\bFOR\s+UPDATE\b/i.test(withoutTrailingSemicolon) ||
        /\bLOCK\s+IN\s+SHARE\s+MODE\b/i.test(withoutTrailingSemicolon) ||
        /\b(UPDLOCK|XLOCK|HOLDLOCK|TABLOCK|TABLOCKX|ROWLOCK|PAGLOCK|NOWAIT|READPAST)\b/i.test(withoutTrailingSemicolon)) {
        throw new Error('SQL Schedule không cho phép locking clause hoặc locking hints.');
    }

    return source;
}
