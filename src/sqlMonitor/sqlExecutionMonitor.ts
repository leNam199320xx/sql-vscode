import * as vscode from 'vscode';

export type SqlExecutionStatus = 'success' | 'error';

export interface SqlExecutionLog {
    id: string;
    timestamp: number;
    connection: string;
    database: string;
    provider: string;
    source: string;
    sql: string;
    durationMs: number;
    status: SqlExecutionStatus;
    rowsAffected?: number;
    error?: string;
}

const STORAGE_KEY = 'sql-table-reader.sqlExecutionLogs.v1';
const MAX_LOGS = 5000;
let state: vscode.Memento | undefined;
let output: vscode.OutputChannel | undefined;
let logs: SqlExecutionLog[] = [];

export function initializeSqlExecutionMonitor(context: vscode.ExtensionContext): void {
    state = context.globalState;
    output = vscode.window.createOutputChannel('SQL Execution Monitor');
    context.subscriptions.push(output);
    logs = state.get<SqlExecutionLog[]>(STORAGE_KEY, []);
}

export function recordSqlExecution(entry: Omit<SqlExecutionLog, 'id' | 'timestamp'>): void {
    const log: SqlExecutionLog = {
        ...entry,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        timestamp: Date.now()
    };
    logs.unshift(log);
    if (logs.length > MAX_LOGS) logs = logs.slice(0, MAX_LOGS);
    void state?.update(STORAGE_KEY, logs);
    output?.appendLine(`[${new Date(log.timestamp).toISOString()}] [${log.status.toUpperCase()}] [${log.durationMs}ms] [${log.source}] ${log.sql.replace(/\\s+/g, ' ').slice(0, 500)}${log.error ? ` | ${log.error}` : ''}`);
}

export function openSqlExecutionMonitor(): void {
    const items = logs.map(log => ({
        label: `${log.status === 'success' ? '$(pass)' : '$(error)'} ${log.sql.replace(/\\s+/g, ' ').slice(0, 110)}`,
        description: `${new Date(log.timestamp).toLocaleString()} · ${log.durationMs} ms · ${log.connection}/${log.database} · ${log.source}`,
        detail: log.error || (log.rowsAffected !== undefined ? `Rows affected: ${log.rowsAffected}` : ''),
        log
    }));
    vscode.window.showQuickPick(items, {
        title: `SQL Execution Monitor · ${logs.length} entries`,
        placeHolder: 'Chọn một câu SQL để xem chi tiết'
    }).then(item => {
        if (!item) return;
        const log = item.log;
        const document = [
            `-- Time: ${new Date(log.timestamp).toISOString()}`,
            `-- Connection: ${log.connection}`,
            `-- Database: ${log.database}`,
            `-- Provider: ${log.provider}`,
            `-- Source: ${log.source}`,
            `-- Duration: ${log.durationMs} ms`,
            `-- Status: ${log.status}`,
            log.rowsAffected === undefined ? '' : `-- Rows affected: ${log.rowsAffected}`,
            log.error ? `-- Error: ${log.error}` : '',
            '',
            log.sql
        ].filter(Boolean).join('\\n');
        vscode.workspace.openTextDocument({ language: 'sql', content: document })
            .then(doc => vscode.window.showTextDocument(doc, { preview: true }));
    });
}

export function clearSqlExecutionLogs(): void {
    logs = [];
    void state?.update(STORAGE_KEY, logs);
    output?.clear();
}

export function showSqlExecutionOutput(): void {
    output?.show(true);
}
