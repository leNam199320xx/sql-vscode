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
