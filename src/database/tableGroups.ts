import * as vscode from 'vscode';

/**
 * Một bảng trong nhóm. Định danh là (connectionKey, table), nên cùng tên bảng
 * ở hai database khác nhau là hai thành viên khác nhau.
 */
export interface GroupMember {
    connectionKey: string;
    connectionName: string;
    table: string;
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
    return memento?.get<GroupMap>(STORAGE_KEY, {}) ?? {};
}

async function writeAll(all: GroupMap): Promise<void> {
    await memento?.update(STORAGE_KEY, all);
    onDidChangeTableGroups.fire();
}

function sameMember(a: GroupMember, b: GroupMember): boolean {
    return a.connectionKey === b.connectionKey && a.table === b.table;
}

/**
 * Lấy toàn bộ nhóm, sắp xếp theo tên.
 */
export function getGroups(): GroupMap {
    const all = readAll();
    const sorted: GroupMap = {};

    for (const name of Object.keys(all).sort()) {
        sorted[name] = all[name];
    }

    return sorted;
}

/**
 * Các nhóm đang chứa một bảng của một kết nối.
 */
export function groupsOfTable(connectionKey: string, table: string): string[] {
    const probe = { connectionKey, table, connectionName: '' };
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

    if (!trimmed || all[trimmed]) {
        return false;
    }

    all[trimmed] = [];
    await writeAll(all);
    return true;
}

/**
 * Xóa nhóm. Các bảng trong nhóm không bị xóa khỏi database.
 */
export async function deleteGroup(name: string): Promise<void> {
    const all = readAll();

    if (!all[name]) {
        return;
    }

    delete all[name];
    await writeAll(all);
}

/**
 * Thêm bảng vào nhóm. Không thêm trùng. Trả về false nếu đã có.
 */
export async function addMember(group: string, member: GroupMember): Promise<boolean> {
    const all = readAll();

    if (!all[group]) {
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
 * Bỏ bảng khỏi một nhóm. Bảng vẫn có thể còn ở nhóm khác.
 */
export async function removeMember(group: string, member: GroupMember): Promise<void> {
    const all = readAll();

    if (!all[group]) {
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
        if (!all[name]) {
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
