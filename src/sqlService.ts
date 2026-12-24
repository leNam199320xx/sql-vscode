import * as vscode from 'vscode';
import * as sql from 'mssql';
import * as fs from 'fs';
import * as path from 'path';

export interface NamedSqlConfig extends sql.config {
    name: string;
}

interface CacheEntry {
    data: any[];
    timestamp: number;
}

// Bộ quản lý Connection Pool cho nhiều DB cùng lúc
const connectionPools = new Map<string, sql.ConnectionPool>();

// Bộ nhớ đệm (Cache) lưu kết quả truy vấn (Thời hạn mặc định: 5 phút)
const queryCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Tạo khóa định danh duy nhất cho mỗi kết nối DB
 */
export function getConnectionKey(cfg: NamedSqlConfig): string {
    return `${cfg.server}:${cfg.port || 1433}:${cfg.database}:${cfg.user}`;
}

/**
 * Lấy kết nối từ Pool nếu đang mở, hoặc tạo kết nối mới và lưu lại
 */
export async function getOrCreatePool(cfg: NamedSqlConfig): Promise<sql.ConnectionPool> {
    const key = getConnectionKey(cfg);
    const existingPool = connectionPools.get(key);

    if (existingPool && existingPool.connected) {
        return existingPool;
    }

    const { name, ...sqlConfig } = cfg;
    const newPool = new sql.ConnectionPool(sqlConfig);
    await newPool.connect();
    connectionPools.set(key, newPool);
    return newPool;
}

/**
 * Lấy danh sách tất cả các Table của một Database
 */
export async function fetchTableList(cfg: NamedSqlConfig): Promise<string[]> {
    const pool = await getOrCreatePool(cfg);
    const result = await pool.request().query(`
        SELECT TABLE_SCHEMA + '.' + TABLE_NAME AS FullTableName
        FROM INFORMATION_SCHEMA.TABLES
        WHERE TABLE_TYPE = 'BASE TABLE'
        ORDER BY TABLE_SCHEMA, TABLE_NAME
    `);
    return result.recordset.map((r: any) => r.FullTableName);
}

/**
 * Đọc dữ liệu của một Table có hỗ trợ Cache (bypassCache = true để ép tải lại từ DB)
 */
export async function fetchTableData(
    cfg: NamedSqlConfig,
    tableName: string,
    bypassCache = false
): Promise<{ rows: any[]; fromCache: boolean; timestamp: number }> {
    const connKey = getConnectionKey(cfg);
    const cacheKey = `${connKey}::${tableName.toLowerCase()}`;
    const now = Date.now();

    if (!bypassCache && queryCache.has(cacheKey)) {
        const cached = queryCache.get(cacheKey)!;
        if (now - cached.timestamp < CACHE_TTL_MS) {
            return { rows: cached.data, fromCache: true, timestamp: cached.timestamp };
        }
    }

    const pool = await getOrCreatePool(cfg);
    const safeTableName = tableName
        .split('.')
        .map(part => `[${part.replace(/[\[\]]/g, '')}]`)
        .join('.');

    const result = await pool.request().query(`SELECT TOP 200 * FROM ${safeTableName}`);
    const rows = result.recordset || [];

    queryCache.set(cacheKey, { data: rows, timestamp: now });
    return { rows, fromCache: false, timestamp: now };
}

/**
 * Đọc danh sách cấu hình kết nối từ VS Code Settings (sql-table-reader.connections)
 */
export function loadConfigsFromFile(): NamedSqlConfig[] {
    const config = vscode.workspace.getConfiguration('sql-table-reader');
    const connections = config.get<NamedSqlConfig[]>('connections', []);
    return Array.isArray(connections) ? connections : [];
}

/**
 * Hiển thị menu chọn nhanh kết nối từ VS Code Settings (mở Settings nếu chưa cấu hình)
 */
export async function selectDatabaseConfig(): Promise<NamedSqlConfig | undefined> {
    const configs = loadConfigsFromFile();

    // Kiểm tra nếu chưa cấu hình hoặc vẫn đang để thông tin mẫu mặc định
    const isDefaultSample =
        configs.length === 1 &&
        configs[0].database === 'YourDatabaseName' &&
        configs[0].password === 'YourPassword123';

    if (configs.length === 0 || isDefaultSample) {
        const action = await vscode.window.showInformationMessage(
            'Chưa có cấu hình kết nối SQL Server trong Settings. Bạn có muốn mở Settings để thiết lập ngay không?',
            'Mở Settings (JSON)'
        );
        if (action === 'Mở Settings (JSON)') {
            await vscode.commands.executeCommand('workbench.action.openSettings', 'sql-table-reader.connections');
        }
        return undefined;
    }

    if (configs.length === 1) {
        return configs[0];
    }

    const selectedItem = await vscode.window.showQuickPick(
        configs.map(cfg => {
            const isConnected = connectionPools.get(getConnectionKey(cfg))?.connected;
            return {
                label: `$(database) ${cfg.name || cfg.database}`,
                description: `${cfg.server} • ${cfg.database} ${isConnected ? '🟢 (Đang kết nối)' : ''}`,
                detail: `User: ${cfg.user}`,
                config: cfg
            };
        }),
        { placeHolder: 'Chọn kết nối SQL Server...', matchOnDescription: true }
    );

    return selectedItem?.config;
}

/**
 * Xóa toàn bộ Cache và đóng tất cả kết nối SQL đang giữ
 */
export async function clearAllPoolsAndCache(): Promise<void> {
    queryCache.clear();
    for (const pool of connectionPools.values()) {
        await pool.close();
    }
    connectionPools.clear();
}
/**
 * Lấy danh sách tên cột là Primary Key của bảng (trả về mảng rỗng nếu bảng không có PK)
 */
export async function fetchPrimaryKeys(cfg: NamedSqlConfig, tableName: string): Promise<string[]> {
    const pool = await getOrCreatePool(cfg);
    const parts = tableName.split('.');
    const schema = parts.length > 1 ? parts[0].replace(/[\[\]]/g, '') : 'dbo';
    const table = parts[parts.length - 1].replace(/[\[\]]/g, '');

    const result = await pool.request()
        .input('schema', sql.NVarChar, schema)
        .input('table', sql.NVarChar, table)
        .query(`
            SELECT kcu.COLUMN_NAME
            FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
            JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu
                ON tc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME
                AND tc.TABLE_SCHEMA = kcu.TABLE_SCHEMA
                AND tc.TABLE_NAME = kcu.TABLE_NAME
            WHERE tc.CONSTRAINT_TYPE = 'PRIMARY KEY'
                AND tc.TABLE_SCHEMA = @schema
                AND tc.TABLE_NAME = @table
            ORDER BY kcu.ORDINAL_POSITION
        `);

    return result.recordset.map((r: any) => r.COLUMN_NAME);
}

/**
 * Cập nhật 1 dòng dữ liệu:
 * - Nếu có primaryKeys: WHERE theo các cột khóa chính
 * - Nếu không có primaryKeys: WHERE theo giá trị gốc (originalRow) của tất cả các cột
 */
export async function updateTableRow(
    cfg: NamedSqlConfig,
    tableName: string,
    originalRow: Record<string, any>,
    updatedValues: Record<string, any>,
    primaryKeys: string[]
): Promise<number> {
    const pool = await getOrCreatePool(cfg);
    const safeTableName = tableName
        .split('.')
        .map(part => `[${part.replace(/[\[\]]/g, '')}]`)
        .join('.');

    const request = pool.request();
    const setClauses: string[] = [];
    const whereClauses: string[] = [];

    // 1. Xây dựng mệnh đề SET cho các cột bị thay đổi
    let setIdx = 0;
    for (const [col, newVal] of Object.entries(updatedValues)) {
        const paramName = `set_${setIdx++}`;
        const safeCol = `[${col.replace(/[\[\]]/g, '')}]`;
        request.input(paramName, newVal);
        setClauses.push(`${safeCol} = @${paramName}`);
    }

    if (setClauses.length === 0) {
        return 0;
    }

    // 2. Xác định các cột dùng cho mệnh đề WHERE
    const whereColumns = primaryKeys.length > 0 ? primaryKeys : Object.keys(originalRow);

    let whereIdx = 0;
    for (const col of whereColumns) {
        const safeCol = `[${col.replace(/[\[\]]/g, '')}]`;
        const origVal = originalRow[col];

        // Bỏ qua nếu giá trị gốc là object phức tạp (như Buffer/JSON object không so sánh trực tiếp được)
        if (origVal !== null && origVal !== undefined && typeof origVal === 'object' && !(origVal instanceof Date)) {
            continue;
        }

        if (origVal === null || origVal === undefined) {
            whereClauses.push(`${safeCol} IS NULL`);
        } else {
            const paramName = `where_${whereIdx++}`;
            // Nếu là chuỗi ISO Date từ JSON gửi về, chuyển lại thành Date để SQL Server so sánh chính xác
            const parsedVal = (typeof origVal === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(origVal))
                ? new Date(origVal)
                : origVal;

            request.input(paramName, parsedVal);
            whereClauses.push(`${safeCol} = @${paramName}`);
        }
    }

    if (whereClauses.length === 0) {
        throw new Error('Không xác định được điều kiện WHERE hợp lệ để cập nhật dòng.');
    }

    // Dùng TOP (1) nếu bảng không có Primary Key để tránh cập nhật nhầm nhiều dòng trùng lặp
    const topClause = primaryKeys.length > 0 ? '' : 'TOP (1)';
    const query = `UPDATE ${topClause} ${safeTableName} SET ${setClauses.join(', ')} WHERE ${whereClauses.join(' AND ')}`;

    const result = await request.query(query);

    // Xóa cache của bảng này để lần đọc tiếp theo lấy dữ liệu mới nhất
    const cacheKey = `${getConnectionKey(cfg)}::${tableName.toLowerCase()}`;
    queryCache.delete(cacheKey);

    return result.rowsAffected[0] || 0;
}
export interface ColumnSchema {
    columnName: string;
    dataType: string;
    isNullable: boolean;
    isIdentity: boolean;
}

/**
 * Lấy metadata cột của bảng (kiểu dữ liệu, nullable, identity)
 */
export async function fetchTableSchema(cfg: NamedSqlConfig, tableName: string): Promise<ColumnSchema[]> {
    const pool = await getOrCreatePool(cfg);
    const parts = tableName.split('.');
    const schema = parts.length > 1 ? parts[0].replace(/[\[\]]/g, '') : 'dbo';
    const table = parts[parts.length - 1].replace(/[\[\]]/g, '');

    const result = await pool.request()
        .input('schema', sql.NVarChar, schema)
        .input('table', sql.NVarChar, table)
        .query(`
            SELECT 
                c.name AS columnName,
                t.name AS dataType,
                c.is_nullable AS isNullable,
                c.is_identity AS isIdentity
            FROM sys.columns c
            JOIN sys.types t ON c.user_type_id = t.user_type_id
            JOIN sys.tables tb ON c.object_id = tb.object_id
            JOIN sys.schemas s ON tb.schema_id = s.schema_id
            WHERE s.name = @schema AND tb.name = @table
            ORDER BY c.column_id
        `);

    return result.recordset;
}

/**
 * Thêm mới 1 dòng (INSERT) - tự động bỏ qua cột IDENTITY và hỗ trợ từ khóa __GETDATE__
 */
export async function insertTableRow(
    cfg: NamedSqlConfig,
    tableName: string,
    rowValues: Record<string, any>,
    schemas: ColumnSchema[]
): Promise<number> {
    const pool = await getOrCreatePool(cfg);
    const safeTableName = tableName
        .split('.')
        .map(part => `[${part.replace(/[\[\]]/g, '')}]`)
        .join('.');

    const identityCols = new Set(
        schemas.filter(s => s.isIdentity).map(s => s.columnName.toLowerCase())
    );

    const request = pool.request();
    const cols: string[] = [];
    const vals: string[] = [];
    let idx = 0;

    for (const [col, val] of Object.entries(rowValues)) {
        // Không truyền cột tự tăng (IDENTITY) vào câu INSERT
        if (identityCols.has(col.toLowerCase())) {
            continue;
        }
        // Bỏ qua nếu người dùng để trống (undefined) để SQL Server tự dùng giá trị DEFAULT
        if (val === undefined) {
            continue;
        }

        const safeCol = `[${col.replace(/[\[\]]/g, '')}]`;
        cols.push(safeCol);

        if (val === '__GETDATE__') {
            vals.push('GETDATE()');
        } else if (val === null) {
            vals.push('NULL');
        } else {
            const paramName = `ins_${idx++}`;
            const parsedVal = (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(val))
                ? new Date(val)
                : val;
            request.input(paramName, parsedVal);
            vals.push(`@${paramName}`);
        }
    }

    if (cols.length === 0) {
        // Trường hợp bảng chỉ có cột IDENTITY -> dùng DEFAULT VALUES
        const result = await request.query(`INSERT INTO ${safeTableName} DEFAULT VALUES`);
        queryCache.delete(`${getConnectionKey(cfg)}::${tableName.toLowerCase()}`);
        return result.rowsAffected[0] || 0;
    }

    const query = `INSERT INTO ${safeTableName} (${cols.join(', ')}) VALUES (${vals.join(', ')})`;
    const result = await request.query(query);

    queryCache.delete(`${getConnectionKey(cfg)}::${tableName.toLowerCase()}`);
    return result.rowsAffected[0] || 0;
}

/**
 * Xóa 1 dòng (DELETE) dựa theo Primary Key hoặc tất cả cột nếu không có PK
 */
export async function deleteTableRow(
    cfg: NamedSqlConfig,
    tableName: string,
    originalRow: Record<string, any>,
    primaryKeys: string[]
): Promise<number> {
    const pool = await getOrCreatePool(cfg);
    const safeTableName = tableName
        .split('.')
        .map(part => `[${part.replace(/[\[\]]/g, '')}]`)
        .join('.');

    const request = pool.request();
    const whereClauses: string[] = [];
    const whereColumns = primaryKeys.length > 0 ? primaryKeys : Object.keys(originalRow);

    let whereIdx = 0;
    for (const col of whereColumns) {
        const safeCol = `[${col.replace(/[\[\]]/g, '')}]`;
        const origVal = originalRow[col];

        if (origVal !== null && origVal !== undefined && typeof origVal === 'object' && !(origVal instanceof Date)) {
            continue;
        }

        if (origVal === null || origVal === undefined) {
            whereClauses.push(`${safeCol} IS NULL`);
        } else {
            const paramName = `del_${whereIdx++}`;
            const parsedVal = (typeof origVal === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(origVal))
                ? new Date(origVal)
                : origVal;
            request.input(paramName, parsedVal);
            whereClauses.push(`${safeCol} = @${paramName}`);
        }
    }

    if (whereClauses.length === 0) {
        throw new Error('Không xác định được điều kiện WHERE hợp lệ để xóa dòng.');
    }

    const topClause = primaryKeys.length > 0 ? '' : 'TOP (1)';
    const query = `DELETE ${topClause} FROM ${safeTableName} WHERE ${whereClauses.join(' AND ')}`;
    const result = await request.query(query);

    queryCache.delete(`${getConnectionKey(cfg)}::${tableName.toLowerCase()}`);
    return result.rowsAffected[0] || 0;
}
/**
 * Thực thi câu lệnh SQL tự do từ ô nhập liệu trên Grid
 */
/**
 * Thực thi câu lệnh SQL tự do từ ô nhập liệu trên Grid
 */
export async function executeCustomSql(
    cfg: NamedSqlConfig,
    rawQuery: string
): Promise<{ rows: any[]; rowsAffected: number }> {
    const pool = await getOrCreatePool(cfg);

    // Loại bỏ từ khóa GO đứng riêng dòng (vì driver tedious không hỗ trợ GO của SSMS)
    const cleanedQuery = rawQuery.replace(/^\s*GO\s*$/gim, ';');

    const result = await pool.request().query(cleanedQuery);

    // Lấy recordset cuối cùng có dữ liệu (hữu ích khi chạy nhiều câu lệnh như DECLARE + SELECT)
    const recordsets = Array.isArray(result.recordsets) ? result.recordsets : [];
    const lastRecordset = recordsets.length > 0
        ? recordsets[recordsets.length - 1]
        : (result.recordset || []);

    const rowsAffected = Array.isArray(result.rowsAffected)
        ? result.rowsAffected.reduce((sum, n) => sum + n, 0)
        : 0;

    return { rows: lastRecordset, rowsAffected };
}
