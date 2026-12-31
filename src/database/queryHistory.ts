import type * as vscode from 'vscode';

/**
 * Lịch sử câu SQL đã chạy, lưu trong globalState của extension.
 */
export interface QueryHistoryEntry {
    sql: string;
    connection: string;
    database?: string;
    timestamp: number;
    status: 'success' | 'error' | 'cancelled';
    rowCount?: number;
    error?: string;
    favorite?: boolean;
}

const HISTORY_KEY = 'sql-table-reader.queryHistory';
const MAX_ENTRIES = 200;

let memento: vscode.Memento | undefined;

/**
 * Gắn globalState của extension để lưu lịch sử.
 */
export function initQueryHistory(state: vscode.Memento): void {
    memento = state;
}

/**
 * Trả về lịch sử, mới nhất đứng đầu.
 */
export function getQueryHistory(): QueryHistoryEntry[] {
    return memento?.get<QueryHistoryEntry[]>(HISTORY_KEY, []) ?? [];
}

/**
 * Thêm một mục vào đầu lịch sử. Bỏ qua câu SQL rỗng.
 */
export async function addQueryHistory(entry: QueryHistoryEntry): Promise<void> {
    if (!memento || entry.sql.trim().length === 0) {
        return;
    }

    const next = [entry, ...getQueryHistory()].slice(0, MAX_ENTRIES);
    await memento.update(HISTORY_KEY, next);
}

/**
 * Xóa toàn bộ lịch sử.
 */
export async function clearQueryHistory(): Promise<void> {
    await memento?.update(HISTORY_KEY, []);
}

/**
 * Đánh dấu/bỏ đánh dấu một truy vấn yêu thích.
 * Định danh bằng timestamp + connection + SQL để tương thích dữ liệu cũ.
 */
export async function setQueryFavorite(
    target: Pick<QueryHistoryEntry, 'sql' | 'connection' | 'timestamp'>,
    favorite: boolean
): Promise<void> {
    if (!memento) return;
    const next = getQueryHistory().map(entry =>
        entry.timestamp === target.timestamp &&
        entry.connection === target.connection &&
        entry.sql === target.sql
            ? { ...entry, favorite }
            : entry
    );
    await memento.update(HISTORY_KEY, next);
}

/** Xóa một truy vấn khỏi lịch sử. */
export async function deleteQueryHistoryEntry(
    target: Pick<QueryHistoryEntry, 'sql' | 'connection' | 'timestamp'>
): Promise<void> {
    if (!memento) return;
    const next = getQueryHistory().filter(entry =>
        !(entry.timestamp === target.timestamp &&
          entry.connection === target.connection &&
          entry.sql === target.sql)
    );
    await memento.update(HISTORY_KEY, next);
}
