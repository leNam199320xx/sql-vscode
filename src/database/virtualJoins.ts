import type { NamedSqlConfig } from './types';
import * as vscode from 'vscode';
import { getOrCreatePool } from './connectionPool';
import { quoteTableName } from './sqlIdentifiers';
import type {
    ColumnDisplayLabel,
    DisplayLabelDocument
} from './displayLabels';
import { resolveDisplayLabels } from './displayLabels';

const CACHE_KEY = 'sql-table-reader.virtualJoinCache.v1';
const MAX_CACHE_ENTRIES = 5000;

type VirtualJoinCache = Record<string, string | null>;
let cacheState: vscode.Memento | undefined;

export function initVirtualJoinCache(state: vscode.Memento): void {
    cacheState = state;
}

function quoteColumnName(columnName: string): string {
    const clean = columnName.trim().replace(/[\[\]]/g, '');
    if (!clean) {
        throw new Error('Tên cột join ảo không được để trống.');
    }
    return `[${clean.replace(/]/g, ']]')}]`;
}

function quoteDatabaseName(database: string): string {
    const clean = database.trim().replace(/[\[\]]/g, '');
    if (!clean) {
        throw new Error('Database của join ảo không được để trống.');
    }
    return `[${clean.replace(/]/g, ']]')}]`;
}

function rawValueKey(value: unknown): string | undefined {
    if (value === null || value === undefined) {
        return undefined;
    }
    if (value instanceof Date) {
        return value.toISOString();
    }
    if (typeof value === 'object') {
        return JSON.stringify(value);
    }
    return String(value);
}

function normalizeIdentifier(value: string): string {
    return value
        .trim()
        .replace(/\s*\.\s*/g, '.')
        .replace(/[\[\]]/g, '')
        .toLowerCase();
}

function cloneDocument(
    document: DisplayLabelDocument
): DisplayLabelDocument {
    return {
        ...document,
        objects: document.objects.map(object => ({
            ...object,
            columns: Object.fromEntries(
                Object.entries(object.columns).map(([name, column]) => [
                    name,
                    {
                        ...column,
                        values: column.values ? { ...column.values } : undefined,
                        resolvedValues: column.resolvedValues
                            ? { ...column.resolvedValues }
                            : undefined,
                        virtualJoin: column.virtualJoin
                            ? { ...column.virtualJoin }
                            : undefined
                    }
                ])
            )
        }))
    };
}

function cacheIdentity(
    config: NamedSqlConfig,
    join: NonNullable<ColumnDisplayLabel['virtualJoin']>
): string {
    return [
        config.server,
        config.port || 1433,
        join.database ?? config.database,
        config.user,
        normalizeIdentifier(join.table),
        normalizeIdentifier(join.column ?? 'Id'),
        normalizeIdentifier(join.displayColumn ?? join.column ?? 'Id')
    ].join('|');
}

function cacheKey(
    config: NamedSqlConfig,
    join: NonNullable<ColumnDisplayLabel['virtualJoin']>,
    value: string
): string {
    return `${cacheIdentity(config, join)}|${value}`;
}

function readCache(): VirtualJoinCache {
    return cacheState?.get<VirtualJoinCache>(CACHE_KEY, {}) ?? {};
}

async function writeCache(cache: VirtualJoinCache): Promise<void> {
    const entries = Object.entries(cache);
    if (entries.length > MAX_CACHE_ENTRIES) {
        const limited = Object.fromEntries(
            entries.slice(entries.length - MAX_CACHE_ENTRIES)
        );
        await cacheState?.update(CACHE_KEY, limited);
        return;
    }

    await cacheState?.update(CACHE_KEY, cache);
}

async function resolveJoinColumn(
    config: NamedSqlConfig,
    column: ColumnDisplayLabel,
    rows: any[],
    forceReload = false
): Promise<Record<string, string>> {
    const join = column.virtualJoin;
    if (!join) {
        return {};
    }

    const joinColumn = join.column ?? 'Id';
    const displayColumn = join.displayColumn ?? joinColumn;
    const values = [
        ...new Map(
            rows
                .map(row => row.__virtualJoinValue)
                .filter(value => value !== null && value !== undefined)
                .map(value => [rawValueKey(value), value])
        ).values()
    ].filter(value => value !== null && value !== undefined);

    if (values.length === 0) {
        return {};
    }

    const valueByKey = new Map(
        values.map(value => [rawValueKey(value)!, value])
    );
    const cache = readCache();
    const resolved: Record<string, string> = {};
    const missingValues: unknown[] = [];

    for (const [valueKey, originalValue] of valueByKey) {
        const key = cacheKey(config, join, valueKey);
        if (forceReload) {
            delete cache[key];
        }
        if (!forceReload && Object.hasOwn(cache, key)) {
            const cached = cache[key];
            if (cached !== null) {
                resolved[valueKey] = cached;
            }
        } else {
            missingValues.push(originalValue);
        }
    }

    if (missingValues.length === 0) {
        return resolved;
    }

    const pool = await getOrCreatePool(config);
    const request = pool.request();
    const placeholders = missingValues.map((value, index) => {
        const name = `join${index}`;
        request.input(name, value);
        return `@${name}`;
    });

    const targetDatabase = join.database ?? config.database;
    const targetTable = `${quoteDatabaseName(
        String(targetDatabase ?? '')
    )}.${quoteTableName(join.table)}`;
    const result = await request.query(`
        SELECT ${quoteColumnName(joinColumn)} AS joinValue,
               ${quoteColumnName(displayColumn)} AS displayValue
        FROM ${targetTable}
        WHERE ${quoteColumnName(joinColumn)} IN (${placeholders.join(', ')})
    `);

    for (const row of result.recordset ?? []) {
        const key = rawValueKey(row.joinValue);
        if (key !== undefined) {
            resolved[key] = rawValueKey(row.displayValue) ?? key;
            cache[cacheKey(config, join, key)] = resolved[key];
        }
    }

    const foundKeys = new Set(Object.keys(resolved));
    for (const value of missingValues) {
        const valueKey = rawValueKey(value);
        if (valueKey !== undefined && !foundKeys.has(valueKey)) {
            cache[cacheKey(config, join, valueKey)] = null;
        }
    }

    await writeCache(cache);
    return resolved;
}

export async function hydrateVirtualJoins(
    config: NamedSqlConfig,
    document: DisplayLabelDocument | undefined,
    sourceTable: string,
    rows: any[],
    options?: { forceReloadColumn?: string }
): Promise<DisplayLabelDocument> {
    if (!document) {
        return { version: 1, objects: [], activeDatabase: config.database };
    }

    const hydrated = cloneDocument(document);
    const resolvedLabels = resolveDisplayLabels(hydrated, sourceTable);

    for (const [columnName, column] of Object.entries(
        resolvedLabels.columns
    )) {
        if (!column.virtualJoin) {
            continue;
        }

        const actualColumn = Object.keys(rows[0] ?? {}).find(
            name => name.toLowerCase() === columnName
        );
        if (!actualColumn) {
            continue;
        }

        const joinRows = rows.map(row => ({
            __virtualJoinValue: row[actualColumn]
        }));
        let resolvedValues: Record<string, string>;
        try {
            resolvedValues = await resolveJoinColumn(
                config,
                column,
                joinRows,
                options?.forceReloadColumn?.toLowerCase() === columnName
            );
        } catch (error) {
            vscode.window.showWarningMessage(
                `Không thể tải join ảo "${sourceTable}.${actualColumn}": ${
                    error instanceof Error ? error.message : String(error)
                }`
            );
            continue;
        }

        column.resolvedValues = resolvedValues;

        for (const object of hydrated.objects) {
            if (
                normalizeIdentifier(object.name) !==
                    normalizeIdentifier(sourceTable) ||
                normalizeIdentifier(object.database) !==
                    normalizeIdentifier(String(config.database ?? ''))
            ) {
                continue;
            }

            const stored = object.columns[columnName];
            if (stored?.virtualJoin) {
                stored.resolvedValues = {
                    ...(stored.resolvedValues ?? {}),
                    ...resolvedValues
                };
            }
        }
    }

    return hydrated;
}

export async function clearVirtualJoinColumnCache(
    config: NamedSqlConfig,
    document: DisplayLabelDocument | undefined,
    sourceTable: string,
    columnName: string
): Promise<boolean> {
    const resolved = resolveDisplayLabels(document, sourceTable);
    const column = resolved.columns[columnName.toLowerCase()];
    const join = column?.virtualJoin;
    if (!join) {
        return false;
    }

    const prefix = `${cacheIdentity(config, join)}|`;
    const cache = readCache();
    let changed = false;
    for (const key of Object.keys(cache)) {
        if (key.startsWith(prefix)) {
            delete cache[key];
            changed = true;
        }
    }

    if (changed) {
        await writeCache(cache);
    }
    return true;
}
