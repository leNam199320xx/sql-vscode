import * as vscode from 'vscode';
import { loadConfigsFromFile } from '../sqlService';
import { getOrCreatePool } from '../database/connectionPool';
import { validateScheduleSelect } from './scheduleSqlSafety';
import { providerExecuteCustomSql } from '../database/providerService';
import { getConnectionKey } from '../database/connectionPool';
import type { NamedSqlConfig } from '../database/types';
import { deleteScheduleResultFiles, saveScheduleResult } from './scheduleResultStore';

export type SqlScheduleKind = 'interval' | 'daily' | 'weekly' | 'once';

export interface SqlScheduleRun {
    id: string;
    scheduleId: string;
    scheduleName: string;
    connectionKey: string;
    startedAt: number;
    completedAt: number;
    durationMs: number;
    status: 'success' | 'error';
    trigger: 'scheduled' | 'manual';
    error?: string;
    resultFile?: string;
}

export interface SqlScheduleVariable {
    name: string;
    source: 'static' | 'query';
    value?: string;
    query?: string;
    defaultValue?: string;
}

export interface SqlSchedule {
    id: string;
    name: string;
    connectionKey: string;
    sql: string;
    variables?: SqlScheduleVariable[];
    kind: SqlScheduleKind;
    intervalMinutes?: number;
    time?: string;
    weekday?: number;
    runAt?: number;
    enabled: boolean;
    nextRunAt: number;
    lastRunAt?: number;
    lastStatus?: 'success' | 'error';
    lastError?: string;
}

const STORAGE_KEY = 'sql-table-reader.schedules.v1';
const HISTORY_KEY = 'sql-table-reader.scheduleHistory.v1';
const MAX_HISTORY = 200;
const POLL_MS = 15_000;
let state: vscode.Memento | undefined;
let timer: ReturnType<typeof setInterval> | undefined;
let running = false;

function schedules(): SqlSchedule[] {
    return state?.get<SqlSchedule[]>(STORAGE_KEY, []) ?? [];
}

async function save(items: SqlSchedule[]): Promise<void> {
    await state?.update(STORAGE_KEY, items);
}

function nextDaily(time: string, from: number): number {
    const [hour, minute] = time.split(':').map(Number);
    const date = new Date(from);
    date.setHours(hour, minute, 0, 0);
    if (date.getTime() <= from) date.setDate(date.getDate() + 1);
    return date.getTime();
}

function nextWeekly(time: string, weekday: number, from: number): number {
    const [hour, minute] = time.split(':').map(Number);
    const date = new Date(from);
    date.setHours(hour, minute, 0, 0);
    let days = (weekday - date.getDay() + 7) % 7;
    if (days === 0 && date.getTime() <= from) days = 7;
    date.setDate(date.getDate() + days);
    return date.getTime();
}

export function calculateNextRun(item: Pick<SqlSchedule, 'kind' | 'intervalMinutes' | 'time' | 'weekday'>, from = Date.now()): number {
    switch (item.kind) {
        case 'interval': return from + Math.max(1, item.intervalMinutes ?? 5) * 60_000;
        case 'daily': return nextDaily(item.time ?? '09:00', from);
        case 'weekly': return nextWeekly(item.time ?? '09:00', item.weekday ?? 1, from);
        case 'once': return 0;
    }
}

async function appendRun(run: SqlScheduleRun): Promise<void> {
    const history = state?.get<SqlScheduleRun[]>(HISTORY_KEY, []) ?? [];
    await state?.update(HISTORY_KEY, [run, ...history].slice(0, MAX_HISTORY));
}

export function getSqlScheduleHistory(): SqlScheduleRun[] {
    return state?.get<SqlScheduleRun[]>(HISTORY_KEY, []) ?? [];
}

export async function clearSqlScheduleHistory(): Promise<void> {
    const history = getSqlScheduleHistory();
    await deleteScheduleResultFiles(history.map(item => item.resultFile).filter((file): file is string => Boolean(file)));
    await state?.update(HISTORY_KEY, []);
}

function sqlLiteral(value: unknown): string {
    if (value === null || value === undefined) return 'NULL';
    if (value instanceof Date) return `'${value.toISOString().replace('T', ' ').replace('Z', '').replace(/'/g, "''")}'`;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    if (typeof value === 'boolean') return value ? '1' : '0';
    if (typeof value === 'string' || typeof value === 'bigint') return `'${String(value).replace(/'/g, "''")}'`;
    throw new Error('Schedule Variable chỉ hỗ trợ giá trị scalar (string, number, boolean, date hoặc NULL).');
}

function replaceScheduleVariables(sql: string, values: Record<string, unknown>): string {
    return sql.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_match, rawName: string) => {
        const name = rawName.toUpperCase();
        if (!Object.prototype.hasOwnProperty.call(values, name)) {
            throw new Error(`Schedule variable "${rawName}" chưa được định nghĩa hoặc chưa resolve.`);
        }
        return sqlLiteral(values[name]);
    });
}

function systemVariables(item: SqlSchedule, runId: string, now = new Date()): Record<string, unknown> {
    const date = (value: Date) => {
        const year = value.getFullYear();
        const month = String(value.getMonth() + 1).padStart(2, '0');
        const day = String(value.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    };
    const yesterday = new Date(now); yesterday.setDate(yesterday.getDate() - 1);
    const tomorrow = new Date(now); tomorrow.setDate(tomorrow.getDate() + 1);
    return {
        CURRENT_DATE: date(now),
        CURRENT_DATETIME: `${date(now)} ${now.toTimeString().slice(0, 8)}`,
        CURRENT_TIME: now.toTimeString().slice(0, 8),
        YESTERDAY: date(yesterday),
        TOMORROW: date(tomorrow),
        CURRENT_YEAR: now.getFullYear(),
        CURRENT_MONTH: String(now.getMonth() + 1).padStart(2, '0'),
        CURRENT_DAY: String(now.getDate()).padStart(2, '0'),
        SCHEDULE_ID: item.id,
        SCHEDULE_NAME: item.name,
        RUN_ID: runId
    };
}

async function executeReadOnlySelect(cfg: NamedSqlConfig, sql: string): Promise<any[]> {
    const safeSql = validateScheduleSelect(sql);
    if (cfg.provider && cfg.provider !== 'mssql') {
        const result = await providerExecuteCustomSql(cfg, safeSql, 1, 100000);
        return result.rows ?? [];
    }
    const pool = await getOrCreatePool(cfg);
    // READ UNCOMMITTED avoids ordinary shared data locks. Reset the pooled
    // session isolation level on both success and failure.
    const batch = `SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
BEGIN TRY
${safeSql}
END TRY
BEGIN CATCH
    SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
    THROW;
END CATCH;
SET TRANSACTION ISOLATION LEVEL READ COMMITTED;`;
    const result = await pool.request().query(batch);
    return result.recordset ?? [];
}

async function execute(item: SqlSchedule): Promise<{ runId: string; resolvedSql: string; variables: Record<string, unknown>; rows: any[] }> {
    const cfg = loadConfigsFromFile().find(c => getConnectionKey(c) === item.connectionKey);
    if (!cfg) throw new Error('Không tìm thấy connection đã lưu. Hãy kiểm tra Settings > sql-table-reader.connections.');

    const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const values = systemVariables(item, runId);
    for (const variable of item.variables ?? []) {
        const name = variable.name.trim().toUpperCase();
        if (!/^[A-Z_][A-Z0-9_]*$/.test(name) || name in values) {
            throw new Error(`Tên biến Schedule không hợp lệ hoặc trùng biến hệ thống: "${variable.name}".`);
        }
        if (variable.source === 'static') {
            values[name] = variable.value ?? variable.defaultValue ?? '';
            continue;
        }
        if (variable.source !== 'query') throw new Error(`Nguồn biến "${name}" không được hỗ trợ.`);
        const variableSql = replaceScheduleVariables(validateScheduleSelect(variable.query ?? ''), values);
        const rows = await executeReadOnlySelect(cfg, variableSql);
        const firstRow = rows[0];
        const firstColumn = firstRow ? Object.keys(firstRow)[0] : undefined;
        const value = firstColumn ? firstRow[firstColumn] : undefined;
        if (value === null || value === undefined) {
            if (variable.defaultValue !== undefined) values[name] = variable.defaultValue;
            else throw new Error(`Dynamic Variable "${name}" không trả về giá trị (dòng đầu/cột đầu).`);
        } else {
            values[name] = value;
        }
    }

    const resolvedSql = replaceScheduleVariables(validateScheduleSelect(item.sql), values);
    const rows = await executeReadOnlySelect(cfg, resolvedSql);
    return { runId, resolvedSql, variables: values, rows };
}

async function tick(): Promise<void> {
    if (running || !state) return;
    running = true;
    try {
        const now = Date.now();
        const items = schedules();
        let changed = false;
        for (const item of items) {
            if (!item.enabled || !item.nextRunAt || item.nextRunAt > now) continue;
            const startedAt = Date.now();
            let runError: string | undefined;
            let resultFile: string | undefined;
            try {
                const result = await execute(item);
                resultFile = await saveScheduleResult(item.name, result.runId, {
                    scheduleId: item.id, scheduleName: item.name, connectionKey: item.connectionKey,
                    startedAt, completedAt: Date.now(), status: 'success', trigger: 'scheduled',
                    sql: item.sql, resolvedSql: result.resolvedSql, variables: result.variables,
                    rowCount: result.rows.length, columns: result.rows[0] ? Object.keys(result.rows[0]) : [], rows: result.rows
                });
                item.lastStatus = 'success';
                item.lastError = undefined;
                vscode.window.showInformationMessage(`SQL Schedule "${item.name}" đã chạy thành công.`);
            } catch (error) {
                runError = error instanceof Error ? error.message : String(error);
                try { resultFile = await saveScheduleResult(item.name, `error-${startedAt}`, { scheduleId: item.id, scheduleName: item.name, connectionKey: item.connectionKey, startedAt, completedAt: Date.now(), status: 'error', trigger: 'scheduled', sql: item.sql, error: runError }); } catch { /* keep schedule failure visible even if result persistence fails */ }
                item.lastStatus = 'error';
                item.lastError = runError;
                vscode.window.showErrorMessage(`SQL Schedule "${item.name}" lỗi: ${item.lastError}`);
            }
            item.lastRunAt = Date.now();
            await appendRun({
                id: `run-${startedAt}-${Math.random().toString(36).slice(2, 7)}`,
                scheduleId: item.id,
                scheduleName: item.name,
                connectionKey: item.connectionKey,
                startedAt,
                completedAt: item.lastRunAt,
                durationMs: item.lastRunAt - startedAt,
                status: runError ? 'error' : 'success',
                trigger: 'scheduled',
                error: runError,
                resultFile
            });
            if (item.kind === 'once') {
                item.enabled = false;
                item.nextRunAt = 0;
            } else {
                item.nextRunAt = calculateNextRun(item, item.lastRunAt);
            }
            changed = true;
        }
        if (changed) await save(items);
    } finally {
        running = false;
    }
}

export function initializeSqlScheduler(context: vscode.ExtensionContext): void {
    state = context.globalState;
    if (timer) clearInterval(timer);
    timer = setInterval(() => void tick(), POLL_MS);
    context.subscriptions.push({ dispose: () => {
        if (timer) clearInterval(timer);
        timer = undefined;
    }});
    void tick();
}

export async function addSqlSchedule(item: Omit<SqlSchedule, 'id' | 'nextRunAt' | 'lastRunAt' | 'lastStatus' | 'lastError'>): Promise<SqlSchedule> {
    const created: SqlSchedule = {
        ...item,
        id: `schedule-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        nextRunAt: item.enabled ? (item.kind === 'once' ? (item.runAt ?? 0) : calculateNextRun(item)) : 0
    };
    const items = schedules();
    items.push(created);
    await save(items);
    return created;
}

export async function runSqlScheduleNow(id: string): Promise<void> {
    const item = schedules().find(x => x.id === id);
    if (!item) throw new Error('Không tìm thấy lịch chạy.');
    const startedAt = Date.now();
    let runError: string | undefined;
    let resultFile: string | undefined;
    try {
        const result = await execute(item);
        resultFile = await saveScheduleResult(item.name, result.runId, {
            scheduleId: item.id, scheduleName: item.name, connectionKey: item.connectionKey,
            startedAt, completedAt: Date.now(), status: 'success', trigger: 'manual',
            sql: item.sql, resolvedSql: result.resolvedSql, variables: result.variables,
            rowCount: result.rows.length, columns: result.rows[0] ? Object.keys(result.rows[0]) : [], rows: result.rows
        });
        item.lastStatus = 'success';
        item.lastError = undefined;
    } catch (error) {
        runError = error instanceof Error ? error.message : String(error);
        try { resultFile = await saveScheduleResult(item.name, `error-${startedAt}`, { scheduleId: item.id, scheduleName: item.name, connectionKey: item.connectionKey, startedAt, completedAt: Date.now(), status: 'error', trigger: 'manual', sql: item.sql, error: runError }); } catch { /* preserve execution error */ }
        item.lastStatus = 'error';
        item.lastError = runError;
        throw error;
    } finally {
        item.lastRunAt = Date.now();
        await appendRun({
            id: `run-${startedAt}-${Math.random().toString(36).slice(2, 7)}`,
            scheduleId: item.id,
            scheduleName: item.name,
            connectionKey: item.connectionKey,
            startedAt,
            completedAt: item.lastRunAt,
            durationMs: item.lastRunAt - startedAt,
            status: runError ? 'error' : 'success',
            trigger: 'manual',
            error: runError,
            resultFile
        });
        if (item.kind !== 'once' && item.enabled) item.nextRunAt = calculateNextRun(item, item.lastRunAt);
        await save(schedules());
    }
}

export async function updateSqlSchedule(id: string, patch: Partial<SqlSchedule>): Promise<void> {
    const items = schedules();
    const item = items.find(x => x.id === id);
    if (!item) return;
    Object.assign(item, patch);
    await save(items);
}

export async function deleteSqlSchedule(id: string): Promise<void> {
    const history = getSqlScheduleHistory();
    const removedRuns = history.filter(item => item.scheduleId === id);
    await deleteScheduleResultFiles(removedRuns.map(item => item.resultFile).filter((file): file is string => Boolean(file)));
    await state?.update(HISTORY_KEY, history.filter(item => item.scheduleId !== id));
    await save(schedules().filter(x => x.id !== id));
}

export function getSqlSchedules(): SqlSchedule[] {
    return schedules();
}
