import * as vscode from 'vscode';
import type { NamedSqlConfig } from './types';
import { getConnectionKey } from './connectionPool';
import { resolveVirtualJoinTargetConfig } from './virtualJoinConnections';
import { providerExecuteCustomSql } from './providerService';
import type { ColumnDisplayLabel, DisplayLabelDocument } from './displayLabels';
import { resolveDisplayLabels } from './displayLabels';

const CACHE_KEY = 'sql-table-reader.virtualJoinCache.v3';
const MAX_CACHE_ENTRIES = 5000;
const LOOKUP_BATCH_SIZE = 400;
type VirtualJoinCache = Record<string, string | null>;
type ProviderType = 'mssql' | 'sqlite' | 'mysql' | 'postgres';
let cacheState: vscode.Memento | undefined;

export function initVirtualJoinCache(state: vscode.Memento): void { cacheState = state; }
function getProvider(config: NamedSqlConfig): ProviderType { return config.provider ?? 'mssql'; }

function quoteIdentifier(provider: ProviderType, value: string): string {
    const identifier = value.trim();
    if (!identifier) throw new Error('Tên đối tượng join ảo không được để trống.');
    if (provider === 'mssql') return '[' + identifier.replace(/]/g, ']]') + ']';
    if (provider === 'mysql') {
        const tick = String.fromCharCode(96);
        return tick + identifier.replaceAll(tick, tick + tick) + tick;
    }
    return '"' + identifier.replace(/"/g, '""') + '"';
}

function splitQualifiedName(input: string): string[] {
    const text = input.trim();
    const parts: string[] = [];
    let part = '';
    let quote: string | null = null;
    const tick = String.fromCharCode(96);
    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (quote) {
            const closing = quote === '[' ? ']' : quote;
            if (char === closing) {
                if (text[i + 1] === closing) { part += closing; i++; }
                else quote = null;
            } else part += char;
            continue;
        }
        if (char === '[' || char === '"' || char === tick) {
            if (part.trim()) throw new Error('Tên bảng join ảo không hợp lệ.');
            quote = char;
        } else if (char === '.') {
            if (!part.trim()) throw new Error('Tên bảng join ảo không hợp lệ.');
            parts.push(part.trim()); part = '';
        } else part += char;
    }
    if (quote || !part.trim()) throw new Error('Tên bảng join ảo không hợp lệ hoặc chưa đóng quote.');
    parts.push(part.trim());
    if (parts.length > 3) throw new Error('Tên bảng join ảo chỉ hỗ trợ tối đa 3 phần.');
    return parts;
}

function quoteTargetTable(provider: ProviderType, tableName: string): string {
    const parts = splitQualifiedName(tableName);
    const local = parts.length === 3 ? parts.slice(1) : parts;
    if (local.length === 1) {
        const schema = provider === 'mssql' ? 'dbo'
            : provider === 'postgres' ? 'public'
                : provider === 'sqlite' ? 'main' : undefined;
        if (schema) return quoteIdentifier(provider, schema) + '.' + quoteIdentifier(provider, local[0]);
    }
    return local.map(part => quoteIdentifier(provider, part)).join('.');
}

function sqlLiteral(value: unknown, provider: ProviderType): string {
    if (value === null || value === undefined) return 'NULL';
    if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
    if (typeof value === 'bigint') return value.toString();
    if (typeof value === 'boolean') return provider === 'postgres'
        ? (value ? 'TRUE' : 'FALSE') : (value ? '1' : '0');
    if (value instanceof Date) return "'" + value.toISOString().replace(/'/g, "''") + "'";
    if (typeof value === 'object') return "'" + JSON.stringify(value).replace(/'/g, "''") + "'";
    const text = String(value).replace(/'/g, "''");
    return provider === 'mssql' ? "N'" + text + "'" : "'" + text + "'";
}

function rawValueKey(value: unknown): string | undefined {
    if (value === null || value === undefined) return undefined;
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
}
function normalizeIdentifier(value: string): string {
    return value.trim().replace(/\s*\.\s*/g, '.').replace(/[\[\]"]/g, '')
        .replaceAll(String.fromCharCode(96), '').toLowerCase();
}

function cloneDocument(document: DisplayLabelDocument): DisplayLabelDocument {
    return {
        ...document,
        objects: document.objects.map(object => ({
            ...object,
            columns: Object.fromEntries(Object.entries(object.columns).map(([name, column]) => [
                name, {
                    ...column,
                    values: column.values ? { ...column.values } : undefined,
                    resolvedValues: column.resolvedValues ? { ...column.resolvedValues } : undefined,
                    virtualJoin: column.virtualJoin ? { ...column.virtualJoin } : undefined
                }
            ]))
        }))
    };
}

function connectionIdentity(config: NamedSqlConfig): string {
    return [getProvider(config), getConnectionKey(config), config.server ?? (config as unknown as { host?: string }).host ?? '', config.port ?? '', config.database ?? '', config.user ?? ''].join('|');
}
function cacheIdentity(sourceConfig: NamedSqlConfig, join: NonNullable<ColumnDisplayLabel['virtualJoin']>, targetConfig: NamedSqlConfig): string {
    return [connectionIdentity(sourceConfig), connectionIdentity(targetConfig), normalizeIdentifier(join.table), normalizeIdentifier(join.column ?? 'Id'), normalizeIdentifier(join.displayColumn ?? join.column ?? 'Id')].join('|');
}
function cacheKey(sourceConfig: NamedSqlConfig, join: NonNullable<ColumnDisplayLabel['virtualJoin']>, targetConfig: NamedSqlConfig, value: string): string {
    return cacheIdentity(sourceConfig, join, targetConfig) + '|' + value;
}
function readCache(): VirtualJoinCache { return cacheState?.get<VirtualJoinCache>(CACHE_KEY, {}) ?? {}; }
async function writeCache(cache: VirtualJoinCache): Promise<void> {
    const entries = Object.entries(cache);
    await cacheState?.update(CACHE_KEY, entries.length > MAX_CACHE_ENTRIES
        ? Object.fromEntries(entries.slice(-MAX_CACHE_ENTRIES)) : cache);
}

async function resolveJoinColumn(
    config: NamedSqlConfig, column: ColumnDisplayLabel, rows: any[], forceReload = false
): Promise<Record<string, string>> {
    const join = column.virtualJoin;
    if (!join) return {};
    const joinColumn = join.column ?? 'Id';
    const displayColumn = join.displayColumn ?? joinColumn;
    const values = [...new Map(rows.map(row => row.__virtualJoinValue)
        .filter(value => value !== null && value !== undefined)
        .map(value => [rawValueKey(value), value])).values()];
    if (!values.length) return {};

    const valueByKey = new Map(values.map(value => [rawValueKey(value)!, value]));
    const targetConfig = await resolveVirtualJoinTargetConfig(config, join.targetConnection, join.database ?? config.database);
    const provider = getProvider(targetConfig);
    const cache = readCache();
    const resolved: Record<string, string> = {};
    const missing: unknown[] = [];
    for (const [key, value] of valueByKey) {
        const entryKey = cacheKey(config, join, targetConfig, key);
        if (forceReload) delete cache[entryKey];
        if (!forceReload && Object.prototype.hasOwnProperty.call(cache, entryKey)) {
            if (cache[entryKey] !== null) resolved[key] = cache[entryKey]!;
        } else missing.push(value);
    }
    if (!missing.length) return resolved;

    const table = quoteTargetTable(provider, join.table);
    const keyColumn = quoteIdentifier(provider, joinColumn);
    const labelColumn = quoteIdentifier(provider, displayColumn);

    for (let offset = 0; offset < missing.length; offset += LOOKUP_BATCH_SIZE) {
        const batch = missing.slice(offset, offset + LOOKUP_BATCH_SIZE);
        const query = [
            'SELECT ' + keyColumn + ' AS joinValue, ' + labelColumn + ' AS displayValue',
            'FROM ' + table,
            'WHERE ' + keyColumn + ' IN (' + batch.map(value => sqlLiteral(value, provider)).join(', ') + ')'
        ].join('\n');
        const result = await providerExecuteCustomSql(targetConfig, query, 1, LOOKUP_BATCH_SIZE);
        for (const row of result.rows ?? []) {
            const key = rawValueKey(row.joinValue ?? row.joinvalue);
            if (key === undefined) continue;
            const display = row.displayValue ?? row.displayvalue;
            resolved[key] = rawValueKey(display) ?? key;
            cache[cacheKey(config, join, targetConfig, key)] = resolved[key];
        }
    }
    const found = new Set(Object.keys(resolved));
    for (const value of missing) {
        const key = rawValueKey(value);
        if (key !== undefined && !found.has(key)) cache[cacheKey(config, join, targetConfig, key)] = null;
    }
    await writeCache(cache);
    return resolved;
}

export async function hydrateVirtualJoins(
    config: NamedSqlConfig, document: DisplayLabelDocument | undefined, sourceTable: string,
    rows: any[], options?: { forceReloadColumn?: string }
): Promise<DisplayLabelDocument> {
    if (!document) return { version: 1, objects: [], activeDatabase: config.database };
    const hydrated = cloneDocument(document);
    const resolvedLabels = resolveDisplayLabels(hydrated, sourceTable);
    for (const [columnName, column] of Object.entries(resolvedLabels.columns)) {
        if (!column.virtualJoin) continue;
        const actualColumn = Object.keys(rows[0] ?? {}).find(name => name.toLowerCase() === columnName);
        if (!actualColumn) continue;
        const joinRows = rows.map(row => ({ __virtualJoinValue: row[actualColumn] }));
        try {
            const resolvedValues = await resolveJoinColumn(config, column, joinRows,
                options?.forceReloadColumn?.toLowerCase() === columnName);
            column.resolvedValues = resolvedValues;
            for (const object of hydrated.objects) {
                if (normalizeIdentifier(object.name) !== normalizeIdentifier(sourceTable) ||
                    normalizeIdentifier(object.database) !== normalizeIdentifier(String(config.database ?? ''))) continue;
                const stored = object.columns[columnName];
                if (stored?.virtualJoin) stored.resolvedValues = { ...(stored.resolvedValues ?? {}), ...resolvedValues };
            }
        } catch (error) {
            vscode.window.showWarningMessage('Không thể tải join ảo "' + sourceTable + '.' + actualColumn + '": ' +
                (error instanceof Error ? error.message : String(error)));
        }
    }
    return hydrated;
}

export async function clearVirtualJoinColumnCache(
    config: NamedSqlConfig, document: DisplayLabelDocument | undefined, sourceTable: string, columnName: string
): Promise<boolean> {
    const join = resolveDisplayLabels(document, sourceTable).columns[columnName.toLowerCase()]?.virtualJoin;
    if (!join) return false;
    const targetConfig = await resolveVirtualJoinTargetConfig(config, join.targetConnection, join.database ?? config.database);
    const prefix = cacheIdentity(config, join, targetConfig) + '|';
    const cache = readCache();
    let changed = false;
    for (const key of Object.keys(cache)) {
        if (key.startsWith(prefix)) { delete cache[key]; changed = true; }
    }
    if (changed) await writeCache(cache);
    return true;
}
