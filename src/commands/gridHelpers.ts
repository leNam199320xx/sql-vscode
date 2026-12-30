
import * as vscode from 'vscode';

import {
    NamedSqlConfig,
    ColumnSchema,
    getConnectionKey,
    fetchTableList,
    fetchTableSchema
} from '../sqlService';

const TABLE_CACHE_PREFIX = 'sqlTableListCache::';
const SCHEMA_CACHE_PREFIX = 'sqlTableSchemaCache::';
const MAX_SCHEMA_CACHE_TABLES = 200;

export async function getCachedOrLiveTables(
    context: vscode.ExtensionContext,
    cfg: NamedSqlConfig
): Promise<string[]> {
    const storageKey =
        TABLE_CACHE_PREFIX + getConnectionKey(cfg);

    let tables = context.workspaceState.get<string[]>(storageKey);

    if (!tables || tables.length === 0) {
        try {
            tables = await fetchTableList(cfg);

            if (tables.length > 0) {
                await context.workspaceState.update(
                    storageKey,
                    tables
                );
            }
        } catch {
            tables = [];
        }
    }

    return tables || [];
}

/**
 * Lấy metadata cột của một bảng.
 *
 * Cache theo connection + schema + table.
 * Mỗi kết nối lưu tối đa 200 bảng.
 */
export async function getCachedOrLiveTableSchema(
    context: vscode.ExtensionContext,
    cfg: NamedSqlConfig,
    tableName: string
): Promise<ColumnSchema[]> {
    const connectionKey = getConnectionKey(cfg);

    const normalizedTableName = tableName
        .replace(/\s+/g, '')
        .replace(/[\[\]]/g, '')
        .toLowerCase();

    const storageKey =
        SCHEMA_CACHE_PREFIX + connectionKey;

    const cache =
        context.workspaceState.get<Record<string, ColumnSchema[]>>(
            storageKey,
            {}
        ) || {};

    const cachedSchema = cache[normalizedTableName];

    if (Array.isArray(cachedSchema) && cachedSchema.length > 0) {
        return cachedSchema;
    }

    const schema = await fetchTableSchema(
        cfg,
        tableName
    );

    if (schema.length === 0) {
        return [];
    }

    const updatedCache: Record<string, ColumnSchema[]> = {
        ...cache
    };

    // Đưa bảng vừa truy cập xuống cuối danh sách cache.
    delete updatedCache[normalizedTableName];

    updatedCache[normalizedTableName] = schema;

    const cacheKeys = Object.keys(updatedCache);

    while (cacheKeys.length > MAX_SCHEMA_CACHE_TABLES) {
        const oldestKey = cacheKeys.shift();

        if (oldestKey) {
            delete updatedCache[oldestKey];
        }
    }

    await context.workspaceState.update(
        storageKey,
        updatedCache
    );

    return schema;
}

export function postWebviewToast(
    panel: vscode.WebviewPanel,
    type: 'success' | 'error' | 'info' | 'warning',
    text: string
) {
    setTimeout(() => {
        panel.webview.postMessage({
            command: 'notifyToast',
            type,
            text
        });
    }, 150);
}

export async function handleExportMessage(
    panel: vscode.WebviewPanel,
    message: unknown,
    defaultBaseName: string
): Promise<void> {
    if (!message || typeof message !== 'object') {
        postWebviewToast(
            panel,
            'error',
            'Dữ liệu Export không hợp lệ.'
        );
        return;
    }

    const payload = message as {
        format?: unknown;
        content?: unknown;
    };

    if (
        payload.format !== 'csv' &&
        payload.format !== 'json'
    ) {
        postWebviewToast(
            panel,
            'error',
            'Định dạng Export không được hỗ trợ.'
        );
        return;
    }

    if (typeof payload.content !== 'string') {
        postWebviewToast(
            panel,
            'error',
            'Nội dung tệp Export không hợp lệ.'
        );
        return;
    }

    const ext = payload.format;

    const baseName = defaultBaseName.trim() || 'export';

    const cleanName =
        baseName.replace(/[^a-zA-Z0-9._-]/g, '_') ||
        'export';

    try {
        const saveUri = await vscode.window.showSaveDialog({
            defaultUri: vscode.Uri.file(
                `${cleanName}.${ext}`
            ),
            filters: ext === 'csv'
                ? { 'CSV Files': ['csv'] }
                : { 'JSON Files': ['json'] }
        });

        if (!saveUri) {
            return;
        }

        const contentBuffer = Buffer.from(
            payload.content,
            'utf8'
        );

        await vscode.workspace.fs.writeFile(
            saveUri,
            contentBuffer
        );

        const savedLocation = saveUri.scheme === 'file'
            ? saveUri.fsPath
            : saveUri.toString();

        postWebviewToast(
            panel,
            'success',
            `Đã xuất tệp thành công: ${savedLocation}`
        );

    } catch (err: unknown) {
        const errorMessage = err instanceof Error
            ? err.message
            : String(err);

        postWebviewToast(
            panel,
            'error',
            `Lỗi lưu tệp: ${errorMessage}`
        );
    }
}

/**
 * Phân tích câu lệnh SQL: nếu chỉ truy vấn trên 1 bảng duy nhất
 * thì trả về tên bảng đó.
 */
export function extractSingleTableName(
    sqlQuery: string
): string | undefined {
    const cleanSql = sqlQuery
        .replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/--[^\r\n]*/g, ' ');

    if (/\bJOIN\b/i.test(cleanSql)) {
        return undefined;
    }

    const fromMatch = cleanSql.match(
        /\bFROM\s+((?:\[[^\]]+\]|[a-zA-Z0-9_]+)(?:\s*\.\s*(?:\[[^\]]+\]|[a-zA-Z0-9_]+))?)(?:\s+(?:AS\s+)?[a-zA-Z0-9_]+)?\s*(?:WHERE|ORDER|GROUP|HAVING|UNION|EXCEPT|INTERSECT|;|$)/i
    );

    if (!fromMatch || !fromMatch[1]) {
        return undefined;
    }

    return fromMatch[1]
        .replace(/\s*\.\s*/g, '.')
        .trim();
}
