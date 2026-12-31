import * as vscode from 'vscode';
import { executeCustomSql, loadConfigsFromFile } from '../sqlService';
import { getConnectionKey } from '../database/connectionPool';
import type { NamedSqlConfig } from '../database/types';

export type SqlScheduleKind = 'interval' | 'daily' | 'weekly' | 'once';

export interface SqlSchedule {
    id: string;
    name: string;
    connectionKey: string;
    sql: string;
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

async function execute(item: SqlSchedule): Promise<void> {
    const cfg = loadConfigsFromFile().find(c => getConnectionKey(c) === item.connectionKey);
    if (!cfg) throw new Error('Không tìm thấy connection đã lưu. Hãy kiểm tra Settings > sql-table-reader.connections.');

    await executeCustomSql(cfg, item.sql, 1, 100);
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
            try {
                await execute(item);
                item.lastStatus = 'success';
                item.lastError = undefined;
                vscode.window.showInformationMessage(`SQL Schedule "${item.name}" đã chạy thành công.`);
            } catch (error) {
                item.lastStatus = 'error';
                item.lastError = error instanceof Error ? error.message : String(error);
                vscode.window.showErrorMessage(`SQL Schedule "${item.name}" lỗi: ${item.lastError}`);
            }
            item.lastRunAt = Date.now();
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
    await execute(item);
    item.lastRunAt = Date.now();
    item.lastStatus = 'success';
    item.lastError = undefined;
    if (item.kind !== 'once' && item.enabled) item.nextRunAt = calculateNextRun(item, item.lastRunAt);
    await save(schedules());
}

export async function updateSqlSchedule(id: string, patch: Partial<SqlSchedule>): Promise<void> {
    const items = schedules();
    const item = items.find(x => x.id === id);
    if (!item) return;
    Object.assign(item, patch);
    await save(items);
}

export async function deleteSqlSchedule(id: string): Promise<void> {
    await save(schedules().filter(x => x.id !== id));
}

export function getSqlSchedules(): SqlSchedule[] {
    return schedules();
}
