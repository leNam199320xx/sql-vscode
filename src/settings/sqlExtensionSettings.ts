import * as vscode from 'vscode';

export interface SqlExtensionSettings {
    scheduleMaxStorageMb: number;
    scheduleRetentionDays: number;
    scheduleMaxRunsPerSchedule: number;
    scheduleWarningPercent: number;
    scheduleAutoCleanup: boolean;
    followIntervalSeconds: number;
}

const SETTINGS_KEY = 'sql-table-reader.extensionSettings.v1';

export const DEFAULT_SQL_EXTENSION_SETTINGS: SqlExtensionSettings = {
    scheduleMaxStorageMb: 1024,
    scheduleRetentionDays: 30,
    scheduleMaxRunsPerSchedule: 100,
    scheduleWarningPercent: 80,
    scheduleAutoCleanup: true,
    followIntervalSeconds: 60
};

let storage: vscode.Memento | undefined;

export function initializeSqlExtensionSettings(context: vscode.ExtensionContext): void {
    storage = context.globalState;
}

export function getSqlExtensionSettings(): SqlExtensionSettings {
    const saved = storage?.get<Partial<SqlExtensionSettings>>(SETTINGS_KEY, {}) ?? {};
    return { ...DEFAULT_SQL_EXTENSION_SETTINGS, ...saved };
}

export async function updateSqlExtensionSettings(
    patch: Partial<SqlExtensionSettings>
): Promise<SqlExtensionSettings> {
    const current = getSqlExtensionSettings();
    const next: SqlExtensionSettings = {
        scheduleMaxStorageMb: clampNumber(patch.scheduleMaxStorageMb ?? current.scheduleMaxStorageMb, 50, 102400),
        scheduleRetentionDays: clampNumber(patch.scheduleRetentionDays ?? current.scheduleRetentionDays, 1, 3650),
        scheduleMaxRunsPerSchedule: clampNumber(patch.scheduleMaxRunsPerSchedule ?? current.scheduleMaxRunsPerSchedule, 1, 100000),
        scheduleWarningPercent: clampNumber(patch.scheduleWarningPercent ?? current.scheduleWarningPercent, 10, 100),
        scheduleAutoCleanup: patch.scheduleAutoCleanup ?? current.scheduleAutoCleanup,
        followIntervalSeconds: clampNumber(patch.followIntervalSeconds ?? current.followIntervalSeconds, 10, 3600)
    };
    await storage?.update(SETTINGS_KEY, next);
    return next;
}

function clampNumber(value: number, min: number, max: number): number {
    if (!Number.isFinite(value)) return min;
    return Math.min(max, Math.max(min, Math.floor(value)));
}
