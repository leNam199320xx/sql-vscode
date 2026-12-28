import * as sql from 'mssql';
import * as vscode from 'vscode';

import type { NamedSqlConfig } from './types';
import { getOrCreatePool, getConnectionKey } from './connectionPool';

/**
 * Trạng thái của bảng tại một thời điểm.
 * maxId chỉ có khi bảng có cột IDENTITY.
 */
export interface TableFingerprint {
    count: number;
    maxId?: number;
}

export interface FollowTarget {
    cfg: NamedSqlConfig;
    schema: string;
    table: string;
}

export interface NewRowsEvent {
    target: FollowTarget;
    newRows: number;
    total: number;
    maxId?: number;
}

interface Watch {
    target: FollowTarget;
    idColumn?: string;
    last?: TableFingerprint;
    timer?: ReturnType<typeof setInterval>;
    busy: boolean;
    failing: boolean;
}

const MIN_INTERVAL_MS = 10_000;
const watches = new Map<string, Watch>();

function quoteIdentifier(name: string): string {
    return '[' + name.replace(/[\[\]]/g, '') + ']';
}

function watchKey(target: FollowTarget): string {
    return `${getConnectionKey(target.cfg)}|${target.schema}.${target.table}`;
}

/**
 * Tên hiển thị của bảng đang theo dõi, ví dụ "dbo.Orders (Local Dev)".
 */
export function describeTarget(target: FollowTarget): string {
    return `${target.schema}.${target.table} (${target.cfg.name || target.cfg.database})`;
}

/**
 * Lấy tên cột IDENTITY của bảng, nếu có.
 */
async function readIdentityColumn(
    cfg: NamedSqlConfig,
    schema: string,
    table: string
): Promise<string | undefined> {
    const pool = await getOrCreatePool(cfg);
    const request = pool.request();
    request.input('full', sql.NVarChar(400), `${quoteIdentifier(schema)}.${quoteIdentifier(table)}`);

    const result = await request.query(`
        SELECT TOP 1 c.name AS idColumn
        FROM sys.identity_columns c
        WHERE c.object_id = OBJECT_ID(@full)
    `);

    return result.recordset[0]?.idColumn;
}

/**
 * Đọc số dòng và (nếu có) MAX của cột IDENTITY.
 */
export async function readFingerprint(
    target: FollowTarget,
    idColumn?: string
): Promise<TableFingerprint> {
    const pool = await getOrCreatePool(target.cfg);
    const fullName = `${quoteIdentifier(target.schema)}.${quoteIdentifier(target.table)}`;

    const maxPart = idColumn ? `, MAX(${quoteIdentifier(idColumn)}) AS maxId` : '';
    const result = await pool.request().query(
        `SELECT COUNT_BIG(*) AS cnt${maxPart} FROM ${fullName}`
    );

    const row = result.recordset[0] || {};

    return {
        count: Number(row.cnt ?? 0),
        maxId: idColumn && row.maxId !== null && row.maxId !== undefined
            ? Number(row.maxId)
            : undefined
    };
}

/**
 * Kiểm tra một bảng có dữ liệu mới so với lần trước hay không.
 * Mới = số dòng tăng, hoặc MAX(IDENTITY) tăng.
 */
export function hasNewData(
    previous: TableFingerprint,
    current: TableFingerprint
): boolean {
    if (current.count > previous.count) {
        return true;
    }

    return (
        current.maxId !== undefined &&
        previous.maxId !== undefined &&
        current.maxId > previous.maxId
    );
}

function readIntervalMs(): number {
    // Đọc cấu hình mỗi lần bắt đầu theo dõi để người dùng đổi được không cần reload.
    const seconds = Number(
        vscode.workspace
            .getConfiguration('sql-table-reader')
            .get<number>('followIntervalSeconds', 60)
    );

    return Math.max(MIN_INTERVAL_MS, (Number.isFinite(seconds) ? seconds : 60) * 1000);
}

async function tick(
    watch: Watch,
    onNewRows: (event: NewRowsEvent) => void,
    onError: (target: FollowTarget, message: string) => void
): Promise<void> {
    if (watch.busy) {
        return;
    }

    watch.busy = true;

    try {
        const current = await readFingerprint(watch.target, watch.idColumn);

        watch.failing = false;

        if (watch.last && hasNewData(watch.last, current)) {
            onNewRows({
                target: watch.target,
                newRows: Math.max(0, current.count - watch.last.count),
                total: current.count,
                maxId: current.maxId
            });
        }

        watch.last = current;
    } catch (error: unknown) {
        // Chỉ báo lỗi lần đầu trong chuỗi lỗi liên tiếp để tránh spam thông báo.
        if (!watch.failing) {
            watch.failing = true;
            onError(watch.target, error instanceof Error ? error.message : String(error));
        }
    } finally {
        watch.busy = false;
    }
}

/**
 * Bắt đầu theo dõi bảng. Lần kiểm tra đầu tiên chỉ ghi nhận trạng thái ban đầu.
 * Trả về false nếu bảng đã được theo dõi.
 */
export async function startFollow(
    target: FollowTarget,
    onNewRows: (event: NewRowsEvent) => void,
    onError: (target: FollowTarget, message: string) => void
): Promise<boolean> {
    const key = watchKey(target);

    if (watches.has(key)) {
        return false;
    }

    const idColumn = await readIdentityColumn(target.cfg, target.schema, target.table);
    const watch: Watch = { target, idColumn, busy: false, failing: false };

    watch.last = await readFingerprint(target, idColumn);
    watch.timer = setInterval(
        () => void tick(watch, onNewRows, onError),
        readIntervalMs()
    );

    watches.set(key, watch);
    return true;
}

/**
 * Dừng theo dõi một bảng. Trả về false nếu bảng không được theo dõi.
 */
export function stopFollow(target: FollowTarget): boolean {
    const key = watchKey(target);
    const watch = watches.get(key);

    if (!watch) {
        return false;
    }

    if (watch.timer) {
        clearInterval(watch.timer);
    }

    watches.delete(key);
    return true;
}

/**
 * Danh sách bảng đang theo dõi.
 */
export function listFollows(): FollowTarget[] {
    return [...watches.values()].map(watch => watch.target);
}

/**
 * Dừng toàn bộ theo dõi, dùng khi extension deactivate.
 */
export function stopAllFollows(): void {
    for (const watch of watches.values()) {
        if (watch.timer) {
            clearInterval(watch.timer);
        }
    }

    watches.clear();
}
