import * as vscode from 'vscode';
import { loadConfigsFromFile } from '../database/configService';
import { getConnectionKey } from '../database/connectionPool';
import {
    addSqlSchedule,
    calculateNextRun,
    getSqlSchedules,
    updateSqlSchedule,
    type SqlScheduleKind
} from './sqlScheduler';
import { validateScheduleSelect } from './scheduleSqlSafety';

function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char] ?? char);
}

export async function openSqlScheduleConfig(context: vscode.ExtensionContext, scheduleId?: string, initial?: { sql?: string; connectionKey?: string; name?: string }): Promise<void> {
    const configs = loadConfigsFromFile().filter(config => Boolean(config.database));
    if (!configs.length) {
        vscode.window.showWarningMessage('Chưa có connection. Hãy cấu hình sql-table-reader.connections trước.');
        return;
    }

    const panel = vscode.window.createWebviewPanel(
        'sqlScheduleConfig',
        'SQL Schedule · Cấu hình',
        vscode.ViewColumn.One,
        { enableScripts: true, retainContextWhenHidden: true }
    );

    const schedules = getSqlSchedules();
    const nonce = [...Array(24)].map(() => Math.random().toString(36)[2] ?? 'x').join('');
    const connectionOptions = configs.map((config, index) => {
        const label = config.name || config.database || 'Connection';
        const details = [config.provider ?? 'mssql', config.server, config.database].filter(Boolean).join(' · ');
        return `<option value="${index}">${escapeHtml(label)} — ${escapeHtml(details)}</option>`;
    }).join('');
    const scheduleOptions = schedules.map(item =>
        `<option value="${escapeHtml(item.id)}" ${item.id === scheduleId ? "selected" : ""}>${escapeHtml(item.name)}</option>`
    ).join('');

    panel.webview.html = `<!DOCTYPE html>
<html lang="vi"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<title>SQL Schedule</title>
<style>
*{box-sizing:border-box}body{padding:28px 34px;color:var(--vscode-foreground);font:13px var(--vscode-font-family);max-width:1050px;margin:auto}
header{display:flex;justify-content:space-between;align-items:center;gap:18px;margin-bottom:24px}h1{font-size:22px;font-weight:600;margin:0 0 6px}.sub,.hint{color:var(--vscode-descriptionForeground)}
.card{border:1px solid var(--vscode-panel-border);border-radius:10px;padding:22px;background:var(--vscode-editor-background);margin-bottom:18px}h2{font-size:15px;margin:0 0 18px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}.field{display:flex;flex-direction:column;gap:7px}.wide{grid-column:1/-1}
label{font-weight:600}input,select,textarea{width:100%;border:1px solid var(--vscode-input-border);border-radius:6px;background:var(--vscode-input-background);color:var(--vscode-input-foreground);padding:9px 10px;font:inherit;outline:none}
input:focus,select:focus,textarea:focus{border-color:var(--vscode-focusBorder)}textarea{min-height:210px;resize:vertical;font-family:var(--vscode-editor-font-family,monospace);line-height:1.5}
.hint{font-size:11px}.actions{display:flex;gap:10px;justify-content:flex-end;margin-top:20px}button{border:1px solid transparent;border-radius:6px;padding:8px 14px;background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);cursor:pointer;font:inherit}
button.primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}button:hover{filter:brightness(1.12)}.hidden{display:none!important}.check{display:flex;align-items:center;gap:8px;font-weight:400}.check input{width:auto}
@media(max-width:680px){body{padding:18px}.grid{grid-template-columns:1fr}.wide{grid-column:auto}header{align-items:flex-start;flex-direction:column}.actions{justify-content:stretch}.actions button{flex:1}}
</style></head><body>
<header><div><h1>SQL Schedule</h1><div class="sub">Cấu hình lệnh SQL chạy tự động theo tần suất hoặc lịch cố định.</div></div><button id="newBtn">＋ Lịch mới</button></header>
<section class="card"><h2>Lịch đã lưu</h2><div class="field"><label for="existing">Chọn lịch để chỉnh sửa</label><select id="existing"><option value="">＋ Tạo lịch mới</option>${scheduleOptions}</select></div></section>
<form id="scheduleForm" class="card"><h2 id="formTitle">Thông tin lịch chạy</h2><div class="grid">
<div class="field"><label for="name">Tên lịch</label><input id="name" required maxlength="100" placeholder="Ví dụ: Đồng bộ dữ liệu mỗi sáng"></div>
<div class="field"><label for="connection">Connection</label><select id="connection">${connectionOptions}</select></div>
<div class="field wide"><label for="sql">SQL command</label><textarea id="sql" spellcheck="false" required placeholder="SELECT ..."></textarea><span class="hint">SQL được lưu nguyên văn và thực thi bằng connection đã chọn.</span></div>
<div class="field wide"><label for="variables">Variables (JSON)</label><textarea id="variables" style="min-height:130px" spellcheck="false" placeholder="[ { &quot;name&quot;: &quot;BATCH_DATE&quot;, &quot;source&quot;: &quot;query&quot;, &quot;query&quot;: &quot;SELECT TOP 1 BatchDate FROM dbo.BatchControl ORDER BY CreatedDate DESC&quot; } ]"></textarea><span class="hint">source: static hoặc query. Query chỉ được SELECT; lấy giá trị dòng đầu tiên, cột đầu tiên. Có thể dùng biến đã khai báo trước đó.</span></div>
<div class="field"><label for="kind">Kiểu lịch</label><select id="kind"><option value="interval">Theo khoảng thời gian</option><option value="daily">Hằng ngày</option><option value="weekly">Hằng tuần</option><option value="once">Một lần</option></select></div>
<div class="field" id="intervalField"><label for="interval">Lặp lại mỗi (phút)</label><input id="interval" type="number" min="1" max="525600" value="15"></div>
<div class="field hidden" id="timeField"><label for="time">Giờ chạy</label><input id="time" type="time" value="09:00"></div>
<div class="field hidden" id="weekdayField"><label for="weekday">Ngày trong tuần</label><select id="weekday"><option value="1">Thứ 2</option><option value="2">Thứ 3</option><option value="3">Thứ 4</option><option value="4">Thứ 5</option><option value="5">Thứ 6</option><option value="6">Thứ 7</option><option value="0">Chủ nhật</option></select></div>
<div class="field hidden" id="dateField"><label for="runAt">Ngày và giờ chạy</label><input id="runAt" type="datetime-local"></div>
<div class="field wide"><label class="check"><input id="enabled" type="checkbox" checked> Kích hoạt lịch sau khi lưu</label></div>
</div><div class="actions"><button type="button" id="cancelBtn">Đóng</button><button type="submit" class="primary">Lưu Schedule</button></div></form>
<script nonce="${nonce}">
const vscode=acquireVsCodeApi();
const schedules=${JSON.stringify(schedules)};
const configs=${JSON.stringify(configs.map(config=>({key:getConnectionKey(config)})))};
let editingId='';const $=id=>document.getElementById(id);
function show(id,visible){$(id).classList.toggle('hidden',!visible)}
function syncKind(){const kind=$('kind').value;show('intervalField',kind==='interval');show('timeField',kind==='daily'||kind==='weekly');show('weekdayField',kind==='weekly');show('dateField',kind==='once')}
function reset(){editingId='';$('existing').value='';$('formTitle').textContent='Tạo Schedule mới';$('name').value='';$('sql').value='';$('variables').value='[]';$('kind').value='interval';$('interval').value='15';$('time').value='09:00';$('weekday').value='1';$('runAt').value='';$('enabled').checked=true;$('connection').selectedIndex=0;syncKind()}
function load(id){if(!id){reset();return}const item=schedules.find(x=>x.id===id);if(!item)return;editingId=id;$('formTitle').textContent='Chỉnh sửa Schedule';$('name').value=item.name;$('sql').value=item.sql;$('variables').value=JSON.stringify(item.variables||[],null,2);$('kind').value=item.kind;$('interval').value=item.intervalMinutes||15;$('time').value=item.time||'09:00';$('weekday').value=String(item.weekday??1);$('runAt').value=item.runAt?new Date(item.runAt-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16):'';$('enabled').checked=item.enabled;const index=configs.findIndex(c=>c.key===item.connectionKey);if(index>=0)$('connection').selectedIndex=index;syncKind()}
$('kind').addEventListener('change',syncKind);$('existing').addEventListener('change',e=>load(e.target.value));$('newBtn').addEventListener('click',reset);$('cancelBtn').addEventListener('click',()=>vscode.postMessage({type:'close'}));
$('scheduleForm').addEventListener('submit',e=>{e.preventDefault();const kind=$('kind').value;let variables;try{variables=JSON.parse($('variables').value||'[]');if(!Array.isArray(variables))throw new Error('Variables phải là một JSON array.')}catch(error){alert('Variables JSON không hợp lệ: '+error.message);return}const data={id:editingId,name:$('name').value.trim(),connectionIndex:Number($('connection').value),sql:$('sql').value.trim(),variables,kind,enabled:$('enabled').checked};if(kind==='interval')data.intervalMinutes=Number($('interval').value);if(kind==='daily'||kind==='weekly')data.time=$('time').value;if(kind==='weekly')data.weekday=Number($('weekday').value);if(kind==='once')data.runAt=new Date($('runAt').value).getTime();vscode.postMessage({type:'save',data})});syncKind();
if(${JSON.stringify(scheduleId ?? '')}) load(${JSON.stringify(scheduleId ?? '')});
else if(${JSON.stringify(initial ?? null)}) { const seed=${JSON.stringify(initial ?? null)}; $('sql').value=seed.sql||''; $('name').value=seed.name||''; const index=configs.findIndex(c=>c.key===seed.connectionKey); if(index>=0)$('connection').selectedIndex=index; }
</script></body></html>`;

    panel.webview.onDidReceiveMessage(async message => {
        if (message.type === 'close') { panel.dispose(); return; }
        if (message.type !== 'save') return;
        try {
            const data = message.data as {
                id: string; name: string; connectionIndex: number; sql: string; variables?: import('./sqlScheduler').SqlScheduleVariable[]; kind: SqlScheduleKind;
                enabled: boolean; intervalMinutes?: number; time?: string; weekday?: number; runAt?: number;
            };
            const config = configs[data.connectionIndex];
            if (!config || !data.name || !data.sql) throw new Error('Tên lịch, connection và SQL là bắt buộc.');
            validateScheduleSelect(data.sql);
            if (data.variables !== undefined && (!Array.isArray(data.variables) || data.variables.length > 100)) throw new Error('Variables phải là danh sách tối đa 100 biến.');
            for (const variable of data.variables ?? []) {
                if (!variable || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(variable.name) || !['static', 'query'].includes(variable.source)) throw new Error('Cấu hình Dynamic Variable không hợp lệ.');
                if (variable.source === 'query') validateScheduleSelect(variable.query ?? '');
            }
            if (data.kind === 'interval' && (!Number.isInteger(data.intervalMinutes) || (data.intervalMinutes ?? 0) < 1)) throw new Error('Khoảng lặp phải lớn hơn hoặc bằng 1 phút.');
            if ((data.kind === 'daily' || data.kind === 'weekly') && !/^([01]\\d|2[0-3]):[0-5]\\d$/.test(data.time ?? '')) throw new Error('Giờ chạy không hợp lệ.');
            if (data.kind === 'once' && (!data.runAt || data.runAt <= Date.now())) throw new Error('Thời điểm chạy một lần phải nằm trong tương lai.');
            const connectionKey = getConnectionKey(config);
            if (data.id) {
                const nextRunAt = data.enabled ? (data.kind === 'once' ? data.runAt ?? 0 : calculateNextRun(data)) : 0;
                await updateSqlSchedule(data.id, { name: data.name, connectionKey, sql: data.sql, variables: data.variables ?? [], kind: data.kind, enabled: data.enabled, intervalMinutes: data.intervalMinutes, time: data.time, weekday: data.weekday, runAt: data.runAt, nextRunAt });
            } else {
                await addSqlSchedule({ name: data.name, connectionKey, sql: data.sql, variables: data.variables ?? [], kind: data.kind, enabled: data.enabled, intervalMinutes: data.intervalMinutes, time: data.time, weekday: data.weekday, runAt: data.runAt });
            }
            vscode.window.showInformationMessage(`Đã lưu SQL Schedule "${data.name}".`);
            panel.dispose();
        } catch (error) {
            vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
        }
    }, undefined, context.subscriptions);
}
