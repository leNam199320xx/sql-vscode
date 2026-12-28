import * as vscode from 'vscode';

import { getConnectionKey } from '../database/connectionPool';
import {
    GroupMap,
    GroupMember,
    addMember,
    createGroup,
    deleteGroup,
    getGroups,
    groupsOfTable,
    mergeGroups,
    removeMember
} from '../database/tableGroups';

const NEW_GROUP_VALUE = '__new__';
const EXPORT_FORMAT = 'sql-table-reader.table-groups';

async function askGroupName(): Promise<string | undefined> {
    const name = await vscode.window.showInputBox({
        prompt: 'Tên nhóm nghiệp vụ (ví dụ: Thanh toán, Khách hàng)',
        ignoreFocusOut: true,
        validateInput: value => value.trim() ? undefined : 'Tên nhóm không được để trống'
    });

    return name?.trim() || undefined;
}

/**
 * Thành viên nhóm từ item bảng trong sidebar (database tree).
 */
function memberFromTreeItem(treeItem: any): GroupMember | undefined {
    if (!treeItem?.dbConfig || !treeItem?.tableName) {
        return undefined;
    }

    const cfg = treeItem.dbConfig;
    return {
        connectionKey: getConnectionKey(cfg),
        connectionName: cfg.name || cfg.database || cfg.server,
        table: String(treeItem.tableName)
    };
}

/**
 * Tạo nhóm mới. Nhóm dùng chung cho mọi kết nối.
 */
async function createTableGroupCommand(): Promise<void> {
    const name = await askGroupName();
    if (!name) {
        return;
    }

    const created = await createGroup(name);
    if (!created) {
        vscode.window.showWarningMessage(`Nhóm "${name}" đã tồn tại.`);
    }
}

/**
 * Thêm bảng (từ database tree) vào một nhóm. Có thể tạo nhóm mới ngay.
 */
async function addTableToGroupCommand(treeItem?: any): Promise<void> {
    const member = memberFromTreeItem(treeItem);
    if (!member) {
        return;
    }

    const items = Object.keys(getGroups()).map(name => ({ label: name, value: name }));
    const picked = await vscode.window.showQuickPick(
        [...items, { label: '$(add) Tạo nhóm mới...', value: NEW_GROUP_VALUE }],
        { placeHolder: `Thêm ${member.table} (${member.connectionName}) vào nhóm` }
    );

    if (!picked) {
        return;
    }

    let group = picked.value;

    if (group === NEW_GROUP_VALUE) {
        const name = await askGroupName();
        if (!name) {
            return;
        }
        await createGroup(name);
        group = name;
    }

    const added = await addMember(group, member);
    if (!added) {
        vscode.window.showInformationMessage(`${member.table} đã có trong nhóm "${group}".`);
    }
}

/**
 * Bỏ bảng khỏi nhóm.
 * - Từ thành viên trong nhóm: bỏ khỏi đúng nhóm đó.
 * - Từ bảng trong database tree: chọn nhóm cần bỏ trong các nhóm đang chứa bảng.
 */
async function removeTableFromGroupCommand(treeItem?: any): Promise<void> {
    if (treeItem?.groupName) {
        const member = memberFromTreeItem(treeItem);
        if (member) {
            await removeMember(treeItem.groupName, member);
        }
        return;
    }

    const member = memberFromTreeItem(treeItem);
    if (!member) {
        return;
    }

    const groups = groupsOfTable(member.connectionKey, member.table);
    if (groups.length === 0) {
        vscode.window.showInformationMessage(`${member.table} chưa thuộc nhóm nào.`);
        return;
    }

    const picked = await vscode.window.showQuickPick(
        groups.map(name => ({ label: name, value: name })),
        { placeHolder: `Bỏ ${member.table} khỏi nhóm` }
    );

    if (picked) {
        await removeMember(picked.value, member);
    }
}

/**
 * Xóa nhóm sau khi xác nhận. Các bảng không bị xóa khỏi database.
 */
async function deleteTableGroupCommand(treeItem?: any): Promise<void> {
    const name = String(treeItem?.groupName ?? treeItem?.label ?? '');
    if (!name) {
        return;
    }

    const confirm = await vscode.window.showWarningMessage(
        `Xóa nhóm "${name}"? Các bảng trong nhóm vẫn còn trong database.`,
        { modal: true },
        'Xóa nhóm'
    );

    if (confirm === 'Xóa nhóm') {
        await deleteGroup(name);
    }
}

/**
 * Xuất toàn bộ nhóm ra file JSON. Không ghi mật khẩu.
 */
async function exportTableGroupsCommand(): Promise<void> {
    const groups = getGroups();

    if (Object.keys(groups).length === 0) {
        vscode.window.showInformationMessage('Chưa có nhóm bảng nào để xuất.');
        return;
    }

    const target = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file('table-groups.json'),
        filters: { JSON: ['json'] }
    });

    if (!target) {
        return;
    }

    const payload = {
        format: EXPORT_FORMAT,
        version: 2,
        groups: Object.fromEntries(
            Object.entries(groups).map(([name, members]) => [
                name,
                members.map(member => ({
                    connection: member.connectionName,
                    connectionKey: member.connectionKey,
                    table: member.table
                }))
            ])
        )
    };

    await vscode.workspace.fs.writeFile(
        target,
        Buffer.from(JSON.stringify(payload, null, 2), 'utf8')
    );

    vscode.window.showInformationMessage(`Đã xuất nhóm bảng ra ${target.fsPath}.`);
}

/**
 * Đọc file nhóm bảng (định dạng version 2). Trả về null nếu sai định dạng.
 */
function parseGroupsPayload(text: string): GroupMap | null {
    let data: any;

    try {
        data = JSON.parse(text);
    } catch {
        return null;
    }

    if (
        !data ||
        data.format !== EXPORT_FORMAT ||
        data.version !== 2 ||
        !data.groups ||
        typeof data.groups !== 'object'
    ) {
        return null;
    }

    const result: GroupMap = {};

    for (const [name, members] of Object.entries<unknown>(data.groups)) {
        if (!name.trim() || !Array.isArray(members)) {
            return null;
        }

        result[name.trim()] = [];

        for (const member of members) {
            const m = member as any;
            if (typeof m?.connectionKey !== 'string' || typeof m?.table !== 'string') {
                return null;
            }

            result[name.trim()].push({
                connectionKey: m.connectionKey,
                connectionName: typeof m.connection === 'string' ? m.connection : m.connectionKey,
                table: m.table
            });
        }
    }

    return result;
}

/**
 * Nhập nhóm từ file JSON và gộp vào nhóm hiện có. Không xóa dữ liệu cũ.
 */
async function importTableGroupsCommand(): Promise<void> {
    const picked = await vscode.window.showOpenDialog({
        canSelectMany: false,
        filters: { JSON: ['json'] }
    });

    if (!picked || picked.length === 0) {
        return;
    }

    const bytes = await vscode.workspace.fs.readFile(picked[0]);
    const groups = parseGroupsPayload(Buffer.from(bytes).toString('utf8'));

    if (!groups) {
        vscode.window.showErrorMessage(
            'File không đúng định dạng nhóm bảng phiên bản 2 (cần format, version 2 và groups).'
        );
        return;
    }

    const added = await mergeGroups(groups);
    vscode.window.showInformationMessage(
        `Đã nhập ${Object.keys(groups).length} nhóm, thêm ${added} thành viên mới.`
    );
}

/**
 * Đăng ký các lệnh quản lý nhóm bảng.
 */
export function registerTableGroupCommands(context: vscode.ExtensionContext): void {
    context.subscriptions.push(
        vscode.commands.registerCommand('sql-table-reader.createTableGroup', createTableGroupCommand),
        vscode.commands.registerCommand('sql-table-reader.addTableToGroup', addTableToGroupCommand),
        vscode.commands.registerCommand('sql-table-reader.removeTableFromGroup', removeTableFromGroupCommand),
        vscode.commands.registerCommand('sql-table-reader.deleteTableGroup', deleteTableGroupCommand),
        vscode.commands.registerCommand('sql-table-reader.exportTableGroups', exportTableGroupsCommand),
        vscode.commands.registerCommand('sql-table-reader.importTableGroups', importTableGroupsCommand)
    );
}
