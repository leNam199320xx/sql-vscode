import * as vscode from 'vscode';

/**
 * Một đối tượng trong nhóm. Dữ liệu cũ không có objectType được xem là table.
 */
export type GroupObjectType = 'table' | 'view' | 'procedure' | 'sqlFile';

export interface GroupMember {
    connectionKey: string;
    connectionName: string;
    table: string;
    objectType?: GroupObjectType;
}

/** { [groupName]: GroupMember[] } */
export type GroupMap = Record<string, GroupMember[]>;

// Khóa mới (v2). Dữ liệu nhóm của phiên bản trước theo từng kết nối không được đọc.
const STORAGE_KEY = 'sql-table-reader.tableGroups.v2';

let memento: vscode.Memento | undefined;

/** Phát sự kiện khi nhóm thay đổi để sidebar tự vẽ lại. */
export const onDidChangeTableGroups = new vscode.EventEmitter<void>();

export function initTableGroups(state: vscode.Memento): void {
    memento = state;
}

function readAll(): GroupMap {
    const stored = memento?.get<GroupMap>(STORAGE_KEY, {}) ?? {};
    const safe = Object.create(null) as GroupMap;

    for (const [name, members] of Object.entries(stored)) {
        if (Array.isArray(members)) {
            safe[name] = members;
        }
    }

    return safe;
}

async function writeAll(all: GroupMap): Promise<void> {
    await memento?.update(STORAGE_KEY, all);
    onDidChangeTableGroups.fire();
}

function sameMember(a: GroupMember, b: GroupMember): boolean {
    return (
        a.connectionKey === b.connectionKey &&
        a.table === b.table &&
        (a.objectType ?? 'table') === (b.objectType ?? 'table')
    );
}

/**
 * Lấy toàn bộ nhóm, sắp xếp theo tên.
 */
export function getGroups(): GroupMap {
    const all = readAll();
    const sorted = Object.create(null) as GroupMap;

    for (const name of Object.keys(all).sort()) {
        sorted[name] = all[name];
    }

    return sorted;
}

/**
 * Các nhóm đang chứa một đối tượng của một kết nối.
 */
export function groupsOfMember(
    connectionKey: string,
    table: string,
    objectType: GroupObjectType = 'table'
): string[] {
    const probe = { connectionKey, table, connectionName: '', objectType };
    const all = readAll();

    return Object.keys(all).filter(name =>
        all[name].some(member => sameMember(member, probe))
    );
}

/**
 * Tạo nhóm mới. Trả về false nếu tên rỗng hoặc đã tồn tại.
 */
export async function createGroup(name: string): Promise<boolean> {
    const trimmed = name.trim();
    const all = readAll();

    if (!trimmed || Object.hasOwn(all, trimmed)) {
        return false;
    }

    all[trimmed] = [];
    await writeAll(all);
    return true;
}

/**
 * Đổi tên nhóm mà vẫn giữ nguyên toàn bộ thành viên.
 * Trả về false nếu tên mới không hợp lệ hoặc đã tồn tại.
 */
export async function renameGroup(oldName: string, newName: string): Promise<boolean> {
    const name = newName.trim();
    const all = readAll();
    if (!Object.hasOwn(all, oldName) || !name || (name !== oldName && Object.hasOwn(all, name))) {
        return false;
    }
    if (name === oldName) return true;
    all[name] = all[oldName];
    delete all[oldName];
    await writeAll(all);
    return true;
}

/**
 * Xóa nhóm. Các đối tượng trong nhóm không bị xóa khỏi database.
 */
export async function deleteGroup(name: string): Promise<void> {
    const all = readAll();

    if (!Object.hasOwn(all, name)) {
        return;
    }

    delete all[name];
    await writeAll(all);
}

/**
 * Thêm đối tượng vào nhóm. Không thêm trùng. Trả về false nếu đã có.
 */
export async function addMember(group: string, member: GroupMember): Promise<boolean> {
    const all = readAll();

    if (!Object.hasOwn(all, group) || !Array.isArray(all[group])) {
        all[group] = [];
    }

    if (all[group].some(existing => sameMember(existing, member))) {
        return false;
    }

    all[group].push(member);
    await writeAll(all);
    return true;
}

/**
 * Bỏ đối tượng khỏi một nhóm. Đối tượng vẫn có thể còn ở nhóm khác.
 */
export async function removeMember(group: string, member: GroupMember): Promise<void> {
    const all = readAll();

    if (!Object.hasOwn(all, group) || !Array.isArray(all[group])) {
        return;
    }

    all[group] = all[group].filter(existing => !sameMember(existing, member));
    await writeAll(all);
}

/**
 * Gộp nhóm nhập từ file vào dữ liệu hiện có. Thành viên trùng được bỏ qua.
 * Trả về số thành viên mới được thêm.
 */
export async function mergeGroups(incoming: GroupMap): Promise<number> {
    const all = readAll();
    let added = 0;

    for (const [name, members] of Object.entries(incoming)) {
        if (!Object.hasOwn(all, name) || !Array.isArray(all[name])) {
            all[name] = [];
        }

        for (const member of members) {
            if (!all[name].some(existing => sameMember(existing, member))) {
                all[name].push(member);
                added++;
            }
        }
    }

    await writeAll(all);
    return added;
}
