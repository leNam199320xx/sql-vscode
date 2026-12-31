import * as vscode from 'vscode';
import type { SqlSchedule } from './sqlScheduler';
import { openScheduleResult } from './scheduleResultStore';
import {
    clearSqlScheduleHistory,
    deleteSqlSchedule,
    getSqlScheduleHistory,
    getSqlSchedules,
    runSqlScheduleNow,
    updateSqlSchedule,
    type SqlScheduleRun
} from './sqlScheduler';

function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char] ?? char);
}

function safeJson(value: unknown): string {
    return (JSON.stringify(value) ?? 'null').replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

function renderHtml(nonce: string, schedules: SqlSchedule[], history: SqlScheduleRun[]): string {
    return `<!DOCTYPE html>
<html lang="vi"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<title>SQL Schedule Dashboard</title>
<style>
*{box-sizing:border-box}body{margin:0;padding:26px 30px;color:var(--vscode-foreground);font:13px var(--vscode-font-family);background:var(--vscode-editor-background)}
main{max-width:1250px;margin:auto}.top{display:flex;justify-content:space-between;align-items:center;gap:16px;margin-bottom:22px}
h1{font-size:22px;margin:0 0 5px;font-weight:650}.muted{color:var(--vscode-descriptionForeground)}.sub{font-size:12px}
button{font:inherit;border:1px solid var(--vscode-button-border,transparent);border-radius:5px;padding:6px 10px;background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);cursor:pointer}
button:hover{filter:brightness(1.12)}button.primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}
button.danger{color:var(--vscode-errorForeground)}button:disabled{opacity:.5;cursor:default}
.metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:22px}
.metric{border:1px solid var(--vscode-panel-border);border-radius:8px;padding:15px;background:var(--vscode-sideBar-background)}
.metric strong{display:block;font-size:24px;font-weight:650;margin-bottom:3px}.metric span{font-size:11px;color:var(--vscode-descriptionForeground)}
.section{border:1px solid var(--vscode-panel-border);border-radius:8px;margin-bottom:18px;overflow:hidden}
.section-head{display:flex;align-items:center;justify-content:space-between;padding:13px 15px;border-bottom:1px solid var(--vscode-panel-border);gap:12px}
h2{font-size:14px;margin:0}.section-body{overflow:auto}
table{border-collapse:collapse;width:100%;min-width:720px}th,td{text-align:left;padding:10px 13px;border-bottom:1px solid var(--vscode-panel-border);vertical-align:middle}
th{font-size:11px;color:var(--vscode-descriptionForeground);font-weight:600;background:var(--vscode-sideBar-background)}
tr:last-child td{border-bottom:0}.name{font-weight:600}.small{font-size:11px;color:var(--vscode-descriptionForeground);margin-top:3px}
.status{display:inline-flex;align-items:center;gap:5px;font-size:11px}.dot{width:7px;height:7px;border-radius:50%;background:var(--vscode-descriptionForeground)}.on .dot{background:var(--vscode-testing-iconPassed)}.off .dot{background:var(--vscode-disabledForeground)}.success{color:var(--vscode-testing-iconPassed)}.error{color:var(--vscode-errorForeground)}
.actions{display:flex;gap:5px;flex-wrap:wrap}.actions button{padding:4px 7px;font-size:11px}
.empty{padding:25px;text-align:center;color:var(--vscode-descriptionForeground)}
.toolbar{display:flex;gap:8px;align-items:center}select{font:inherit;padding:6px 8px;border:1px solid var(--vscode-dropdown-border);border-radius:5px;background:var(--vscode-dropdown-background);color:var(--vscode-dropdown-foreground)}
@media(max-width:700px){body{padding:16px}.metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.top{align-items:flex-start;flex-direction:column}}
</style></head><body><main>
<header class="top"><div><h1>SQL Schedule Dashboard</h1><div class="sub muted">Theo dõi lịch chạy SQL và lịch sử thực thi trong VS Code.</div></div>
<div class="toolbar"><button id="settings">⚙ Settings</button><button id="refresh">↻ Làm mới</button><button class="primary" id="create">＋ Tạo Schedule</button></div></header>
<div class="metrics" id="metrics"></div>
<section class="section"><div class="section-head"><h2>Danh sách Schedule</h2><span class="muted" id="scheduleCount"></span></div><div class="section-body" id="scheduleTable"></div></section>
<section class="section"><div class="section-head"><h2>Lịch sử thực thi</h2><div class="toolbar"><select id="historyFilter"><option value="all">Tất cả trạng thái</option><option value="success">Thành công</option><option value="error">Thất bại</option></select><button class="danger" id="clearHistory">Xóa lịch sử</button></div></div><div class="section-body" id="historyTable"></div></section>
</main>
<script nonce="${nonce}">
const vscode=acquireVsCodeApi();
let schedules=${safeJson(schedules)};
let history=${safeJson(history)};
const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=value=>value?new Date(value).toLocaleString():'—';
const duration=value=>value<1000?value+' ms':(value/1000).toFixed(2)+' s';
function scheduleText(item){if(item.kind==='interval')return 'Mỗi '+(item.intervalMinutes||5)+' phút';if(item.kind==='daily')return 'Hằng ngày · '+(item.time||'09:00');if(item.kind==='weekly')return 'Hằng tuần · '+(item.time||'09:00');return 'Một lần · '+fmt(item.runAt)}
function render(){
const enabled=schedules.filter(x=>x.enabled).length;
const success=history.filter(x=>x.status==='success').length;
const errors=history.filter(x=>x.status==='error').length;
$('metrics').innerHTML=[['Tổng Schedule',schedules.length],['Đang kích hoạt',enabled],['Lần chạy thành công',success],['Lần chạy lỗi',errors]].map(x=>'<div class="metric"><strong>'+x[1]+'</strong><span>'+x[0]+'</span></div>').join('');
$('scheduleCount').textContent=schedules.length+' lịch';
$('scheduleTable').innerHTML=schedules.length?'<table><thead><tr><th>Tên lịch</th><th>Lịch chạy</th><th>Trạng thái</th><th>Lần chạy gần nhất</th><th>Lần tiếp theo</th><th>Thao tác</th></tr></thead><tbody>'+schedules.map(item=>'<tr><td><div class="name">'+esc(item.name)+'</div><div class="small">'+esc(item.connectionKey)+'</div></td><td>'+esc(scheduleText(item))+'</td><td><span class="status '+(item.enabled?'on':'off')+'"><i class="dot"></i>'+(item.enabled?'Đang bật':'Đã tắt')+'</span><div class="small '+(item.lastStatus||'')+'">'+(item.lastStatus==='success'?'Thành công':item.lastStatus==='error'?'Thất bại':'Chưa chạy')+'</div></td><td>'+fmt(item.lastRunAt)+(item.lastError?'<div class="small error">'+esc(item.lastError)+'</div>':'')+'</td><td>'+fmt(item.nextRunAt)+'</td><td><div class="actions"><button data-action="run" data-id="'+esc(item.id)+'">▶ Chạy</button><button data-action="toggle" data-id="'+esc(item.id)+'">'+(item.enabled?'Tắt':'Bật')+'</button><button data-action="edit" data-id="'+esc(item.id)+'">Sửa</button><button class="danger" data-action="delete" data-id="'+esc(item.id)+'">Xóa</button></div></td></tr>').join('')+'</tbody></table>':'<div class="empty">Chưa có Schedule nào. Hãy tạo lịch chạy SQL đầu tiên.</div>';
const filter=$('historyFilter').value;
const rows=history.filter(x=>filter==='all'||x.status===filter);
$('historyTable').innerHTML=rows.length?'<table><thead><tr><th>Schedule</th><th>Kích hoạt</th><th>Bắt đầu</th><th>Thời lượng</th><th>Kết quả</th><th>Chi tiết lỗi</th></tr></thead><tbody>'+rows.map(item=>'<tr><td class="name">'+esc(item.scheduleName)+'</td><td>'+ (item.trigger==='manual'?'Thủ công':'Tự động')+'</td><td>'+fmt(item.startedAt)+'</td><td>'+duration(item.durationMs)+'</td><td class="'+item.status+'">'+(item.status==='success'?'Thành công':'Thất bại')+'</td><td class="error">'+esc(item.error||'—')+(item.resultFile?'<div><button data-action="result" data-id="'+esc(item.scheduleId)+'" data-file="'+esc(item.resultFile)+'">Mở file kết quả</button></div>':'')+'</td></tr>').join('')+'</tbody></table>':'<div class="empty">Chưa có lịch sử thực thi phù hợp.</div>';
}
$('scheduleTable').addEventListener('click',event=>{const button=event.target.closest('button[data-action]');if(button)vscode.postMessage({type:'action',action:button.dataset.action,id:button.dataset.id})});
$('historyTable').addEventListener('click',event=>{const button=event.target.closest('button[data-action="result"]');if(button)vscode.postMessage({type:'action',action:'result',id:button.dataset.id,file:button.dataset.file})});
$('settings').onclick=()=>vscode.postMessage({type:'settings'});\n$('refresh').onclick=()=>vscode.postMessage({type:'refresh'});
$('create').onclick=()=>vscode.postMessage({type:'create'});
$('clearHistory').onclick=()=>{if(confirm('Xóa toàn bộ lịch sử thực thi Schedule?'))vscode.postMessage({type:'clearHistory'})};
$('historyFilter').onchange=render;
window.addEventListener('message',event=>{if(event.data.type==='data'){schedules=event.data.schedules;history=event.data.history;render()}});
render();
setInterval(()=>vscode.postMessage({type:'refresh'}),15000);
</script></body></html>`;
}

export function openSqlScheduleDashboard(context: vscode.ExtensionContext): void {
    const panel = vscode.window.createWebviewPanel(
        'sqlScheduleDashboard',
        'SQL Schedule Dashboard',
        vscode.ViewColumn.One,
        { enableScripts: true, retainContextWhenHidden: true }
    );
    const nonce = [...Array(24)].map(() => Math.random().toString(36)[2] ?? 'x').join('');
    const refresh = () => panel.webview.postMessage({
        type: 'data',
        schedules: getSqlSchedules(),
        history: getSqlScheduleHistory()
    });
    panel.webview.html = renderHtml(nonce, getSqlSchedules(), getSqlScheduleHistory());
    panel.webview.onDidReceiveMessage(async message => {
        try {
            if (message.type === 'refresh') { refresh(); return; }\n            if (message.type === 'settings') { await vscode.commands.executeCommand('sql-table-reader.openExtensionSettings'); return; }
            if (message.type === 'create') {
                await vscode.commands.executeCommand('sql-table-reader.openSqlScheduleConfig');
                return;
            }
            if (message.type === 'clearHistory') {
                await clearSqlScheduleHistory();
                refresh();
                vscode.window.showInformationMessage('Đã xóa lịch sử chạy SQL Schedule.');
                return;
            }
            if (message.type !== 'action' || typeof message.id !== 'string') return;
            const item = getSqlSchedules().find(x => x.id === message.id);
            if (!item) { refresh(); return; }
            if (message.action === 'result') {
                if (typeof message.file === 'string' && message.file) await openScheduleResult(message.file);
            } else if (message.action === 'run') {
                await runSqlScheduleNow(item.id);
                vscode.window.showInformationMessage(`Đã chạy Schedule "${item.name}" thành công.`);
            } else if (message.action === 'toggle') {
                const enabled = !item.enabled;
                await updateSqlSchedule(item.id, {
                    enabled,
                    nextRunAt: enabled ? (item.kind === 'once' ? item.runAt ?? 0 : Date.now() + 1000) : 0
                });
            } else if (message.action === 'edit') {
                await vscode.commands.executeCommand('sql-table-reader.openSqlScheduleConfig', item.id);
            } else if (message.action === 'delete') {
                const confirm = await vscode.window.showWarningMessage(`Xóa Schedule "${item.name}"?`, { modal: true }, 'Xóa');
                if (confirm === 'Xóa') await deleteSqlSchedule(item.id);
            }
            refresh();
        } catch (error) {
            vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
            refresh();
        }
    }, undefined, context.subscriptions);
}
