import * as vscode from 'vscode';
import { loadConfigsFromFile } from '../database/configService';
import { getConnectionKey } from '../database/connectionPool';
import type { SqlSchedule, SqlScheduleKind } from './sqlScheduler';
import type { NamedSqlConfig } from '../database/types';

interface ConnectionPick extends vscode.QuickPickItem { config: NamedSqlConfig; }
import { addSqlSchedule, deleteSqlSchedule, getSqlSchedules, runSqlScheduleNow, updateSqlSchedule } from './sqlScheduler';

const weekdays = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

async function createSchedule(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    const sql = editor?.document.getText().trim();
    if (!sql || editor?.document.languageId !== 'sql') {
        vscode.window.showWarningMessage('Hãy mở file/cửa sổ SQL và đặt con trỏ trong editor trước khi tạo Schedule.');
        return;
    }
    const name = await vscode.window.showInputBox({ prompt: 'Tên lịch chạy SQL', placeHolder: 'Ví dụ: Đồng bộ dữ liệu mỗi sáng', validateInput: v => v.trim() ? undefined : 'Tên lịch không được để trống.' });
    if (!name) return;

    const configs = loadConfigsFromFile().filter(c => c.database && c.name !== 'YourDatabaseName');
    if (!configs.length) {
        vscode.window.showErrorMessage('Chưa có connection. Hãy cấu hình sql-table-reader.connections trong Settings.');
        return;
    }
    const selected: NamedSqlConfig | undefined = configs.length === 1 ? configs[0] : (await vscode.window.showQuickPick<ConnectionPick>(configs.map(c => ({
        label: c.name || c.database || 'Connection',
        description: `${c.provider ?? 'mssql'} · ${c.server ?? c.database} · ${c.database}`,
        config: c
    })), { placeHolder: 'Chọn connection để chạy SQL' }))?.config;
    if (!selected) return;

    const kind = await vscode.window.showQuickPick([
        { label: 'Mỗi khoảng thời gian', description: 'Ví dụ mỗi 5, 15, 30 hoặc 60 phút', value: 'interval' as const },
        { label: 'Hằng ngày', description: 'Chạy vào một giờ cố định mỗi ngày', value: 'daily' as const },
        { label: 'Hằng tuần', description: 'Chạy vào một thứ và giờ cố định', value: 'weekly' as const },
        { label: 'Một lần', description: 'Chạy tại ngày giờ cụ thể', value: 'once' as const }
    ], { placeHolder: 'Chọn kiểu lịch' });
    if (!kind) return;

    let intervalMinutes: number | undefined;
    let time: string | undefined;
    let weekday: number | undefined;
    let runAt: number | undefined;
    if (kind.value === 'interval') {
        const value = await vscode.window.showInputBox({ prompt: 'Lặp lại mỗi bao nhiêu phút?', value: '15', validateInput: v => Number.isInteger(Number(v)) && Number(v) >= 1 ? undefined : 'Nhập số phút nguyên lớn hơn hoặc bằng 1.' });
        if (!value) return;
        intervalMinutes = Number(value);
    } else if (kind.value === 'daily' || kind.value === 'weekly') {
        time = await vscode.window.showInputBox({ prompt: 'Giờ chạy theo định dạng HH:mm', value: '09:00', validateInput: v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? undefined : 'Giờ phải có định dạng HH:mm.' });
        if (!time) return;
        if (kind.value === 'weekly') {
            const day = await vscode.window.showQuickPick(weekdays.map((label, value) => ({ label, value })), { placeHolder: 'Chọn thứ chạy' });
            if (!day) return;
            weekday = day.value;
        }
    } else {
        const date = await vscode.window.showInputBox({ prompt: 'Thời điểm chạy một lần (YYYY-MM-DD HH:mm)', placeHolder: '2027-01-05 08:30', validateInput: v => {
            const parsed = new Date(v.replace(' ', 'T'));
            return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(v) && !Number.isNaN(parsed.getTime()) && parsed.getTime() > Date.now() ? undefined : 'Nhập thời điểm tương lai theo YYYY-MM-DD HH:mm.';
        }});
        if (!date) return;
        runAt = new Date(date.replace(' ', 'T')).getTime();
    }

    const created = await addSqlSchedule({
        name: name.trim(),
        connectionKey: getConnectionKey(selected),
        sql,
        kind: kind.value as SqlScheduleKind,
        intervalMinutes,
        time,
        weekday,
        runAt,
        enabled: true
    });
    vscode.window.showInformationMessage(`Đã tạo Schedule "${created.name}". Lịch sẽ chạy khi VS Code đang mở.`);
}

function describe(item: SqlSchedule): string {
    const schedule = item.kind === 'interval' ? `Mỗi ${item.intervalMinutes} phút`
        : item.kind === 'daily' ? `Hằng ngày lúc ${item.time}`
        : item.kind === 'weekly' ? `${weekdays[item.weekday ?? 1]} lúc ${item.time}`
        : `Một lần: ${new Date(item.runAt ?? 0).toLocaleString()}`;
    return `${item.enabled ? 'Đang bật' : 'Đã tắt'} · ${schedule} · ${item.lastStatus ? 'Lần cuối: ' + item.lastStatus : 'Chưa chạy'}`;
}

async function manageSchedules(): Promise<void> {
    while (true) {
        const items = getSqlSchedules();
        const picked = await vscode.window.showQuickPick([
            ...items.map(item => ({ label: `${item.enabled ? '$(clock)' : '$(circle-slash)'} ${item.name}`, description: describe(item), detail: item.sql.slice(0, 180), item })),
            { label: '$(add) Tạo Schedule mới...', item: undefined }
        ], { placeHolder: 'SQL Schedule — chọn lịch để quản lý', matchOnDescription: true, matchOnDetail: true });
        if (!picked) return;
        if (!picked.item) { await createSchedule(); continue; }
        const item = picked.item;
        const action = await vscode.window.showQuickPick([
            { label: item.enabled ? 'Tắt lịch' : 'Bật lịch', value: 'toggle' },
            { label: 'Chạy ngay', value: 'run' },
            { label: 'Xóa lịch', value: 'delete' },
            { label: 'Xem SQL', value: 'view' }
        ], { placeHolder: item.name });
        if (!action) continue;
        if (action.value === 'toggle') {
            const enabled = !item.enabled;
            await updateSqlSchedule(item.id, { enabled, nextRunAt: enabled ? (item.kind === 'once' ? item.runAt ?? 0 : Date.now() + 1000) : 0 });
        } else if (action.value === 'run') {
            try { await runSqlScheduleNow(item.id); vscode.window.showInformationMessage(`Đã chạy "${item.name}" thành công.`); }
            catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        } else if (action.value === 'delete') {
            const confirm = await vscode.window.showWarningMessage(`Xóa Schedule "${item.name}"?`, { modal: true }, 'Xóa');
            if (confirm === 'Xóa') await deleteSqlSchedule(item.id);
        } else {
            const doc = await vscode.workspace.openTextDocument({ language: 'sql', content: item.sql });
            await vscode.window.showTextDocument(doc, { preview: true });
        }
    }
}

export function registerSqlScheduleCommands(context: vscode.ExtensionContext): void {
    context.subscriptions.push(
        vscode.commands.registerCommand('sql-table-reader.createSqlSchedule', createSchedule),
        vscode.commands.registerCommand('sql-table-reader.manageSqlSchedules', manageSchedules)
    );
}
