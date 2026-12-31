import * as vscode from 'vscode';
import {
    getSqlExtensionSettings,
    updateSqlExtensionSettings,
    type SqlExtensionSettings
} from './sqlExtensionSettings';
import { cleanupScheduleResults, getScheduleStorageStats } from '../schedule/scheduleResultStore';

function escapeJson(value: unknown): string {
    return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

function renderHtml(nonce: string, settings: SqlExtensionSettings, stats: { fileCount: number; totalBytes: number; scheduleCount: number }): string {
    return `<!DOCTYPE html>
<html lang="vi"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<title>SQL Extension Settings</title>
<style>
*{box-sizing:border-box}body{margin:0;padding:28px;color:var(--vscode-foreground);font:13px var(--vscode-font-family);background:var(--vscode-editor-background)}
main{max-width:1050px;margin:auto}.header{display:flex;justify-content:space-between;align-items:center;margin-bottom:24px;gap:16px}
h1{font-size:23px;margin:0 0 5px}.muted{color:var(--vscode-descriptionForeground)}.layout{display:grid;grid-template-columns:210px minmax(0,1fr);gap:22px}
nav{display:flex;flex-direction:column;gap:5px}nav button{text-align:left;background:transparent;color:var(--vscode-foreground);border:0;padding:10px 12px;border-radius:6px}
nav button.active,nav button:hover{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}
.panel{border:1px solid var(--vscode-panel-border);border-radius:9px;padding:20px;margin-bottom:16px}
h2{font-size:15px;margin:0 0 5px}.desc{font-size:12px;color:var(--vscode-descriptionForeground);margin-bottom:18px}
.field{display:grid;grid-template-columns:minmax(0,1fr) 180px;align-items:center;gap:20px;padding:13px 0;border-top:1px solid var(--vscode-panel-border)}
.field:first-of-type{border-top:0}.field strong{display:block;font-weight:600;margin-bottom:4px}.field small{color:var(--vscode-descriptionForeground)}
input[type=number]{width:100%;padding:7px 9px;color:var(--vscode-input-foreground);background:var(--vscode-input-background);border:1px solid var(--vscode-input-border);border-radius:5px}
input[type=checkbox]{accent-color:var(--vscode-focusBorder);width:16px;height:16px}
.check{display:flex;align-items:center;gap:9px}.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:16px}
.stat{background:var(--vscode-sideBar-background);border:1px solid var(--vscode-panel-border);border-radius:7px;padding:13px}
.stat b{display:block;font-size:21px;margin-bottom:3px}.stat span{font-size:11px;color:var(--vscode-descriptionForeground)}
.actions{display:flex;justify-content:flex-end;gap:8px;margin-top:18px}
button.action{border:1px solid var(--vscode-button-border,transparent);border-radius:5px;padding:7px 12px;background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);cursor:pointer}
button.primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}
button.danger{color:var(--vscode-errorForeground)}.notice{padding:12px;border-left:3px solid var(--vscode-textLink-foreground);background:var(--vscode-textBlockQuote-background);color:var(--vscode-descriptionForeground);line-height:1.5}
.hidden{display:none}.status{font-size:12px;color:var(--vscode-descriptionForeground);margin-right:auto;align-self:center}
@media(max-width:700px){body{padding:16px}.layout{grid-template-columns:1fr}nav{flex-direction:row;flex-wrap:wrap}.stats{grid-template-columns:1fr}}
</style></head><body><main>
<header class="header"><div><h1>SQL Extension Settings</h1><div class="muted">Quản lý cấu hình và dữ liệu lưu trữ của extension.</div></div><button class="action" id="openVsSettings">VS Code Settings ↗</button></header>
<div class="layout"><nav>
<button class="active" data-tab="storage">Schedule & Storage</button>
<button data-tab="security">Security</button>
</nav><div>
<section id="tab-storage">
<div class="panel"><h2>Schedule Result Storage</h2><div class="desc">Các file kết quả được mã hóa AES-256-GCM và lưu trong VS Code Global Storage.</div>
<div class="stats"><div class="stat"><b id="fileCount">—</b><span>File kết quả</span></div><div class="stat"><b id="used">—</b><span>Đang sử dụng</span></div><div class="stat"><b id="scheduleCount">—</b><span>Schedule có dữ liệu</span></div></div>
<div class="field"><div><strong>Giới hạn dung lượng</strong><small>Tổng dung lượng tối đa dành cho file kết quả.</small></div><input id="scheduleMaxStorageMb" type="number" min="50" max="102400"></div>
<div class="field"><div><strong>Thời gian lưu (ngày)</strong><small>Tự động xóa kết quả cũ hơn số ngày này.</small></div><input id="scheduleRetentionDays" type="number" min="1" max="3650"></div>
<div class="field"><div><strong>Số kết quả tối đa mỗi Schedule</strong><small>Giữ lại các lần chạy mới nhất của từng Schedule.</small></div><input id="scheduleMaxRunsPerSchedule" type="number" min="1" max="100000"></div>
<div class="field"><div><strong>Ngưỡng cảnh báo dung lượng (%)</strong><small>Cảnh báo khi mức sử dụng đạt ngưỡng này.</small></div><input id="scheduleWarningPercent" type="number" min="10" max="100"></div>
<div class="field"><div><strong>Tự động dọn dẹp</strong><small>Áp dụng chính sách lưu trữ sau mỗi lần ghi kết quả.</small></div><label class="check"><input id="scheduleAutoCleanup" type="checkbox"> Bật</label></div>
<div class="actions"><span class="status" id="status"></span><button class="action danger" id="cleanup">Dọn dẹp ngay</button><button class="action primary" id="save">Lưu cấu hình</button></div>
</div>
<div class="panel"><h2>Storage location</h2><div class="desc">Dữ liệu được lưu trong thư mục Global Storage riêng của extension. Không nên xóa thủ công khi extension đang hoạt động.</div><div class="notice">Giới hạn dung lượng chỉ áp dụng cho file kết quả Schedule (.enc), không áp dụng cho file export CSV/JSON do người dùng chủ động lưu.</div></div>
</section>
<section id="tab-security" class="hidden">
<div class="panel"><h2>Security & Privacy</h2><div class="desc">Thông tin về cách extension bảo vệ dữ liệu.</div>
<div class="notice">Mật khẩu kết nối được lưu bằng VS Code SecretStorage. File kết quả Schedule được mã hóa AES-256-GCM trước khi ghi xuống ổ đĩa. File export do người dùng tạo vẫn giữ định dạng gốc và không tự động mã hóa.</div>
</div></section>
</div></div>
</main>
<script nonce="${nonce}">
const vscode=acquireVsCodeApi();
const settings=${escapeJson(settings)};
const stats=${escapeJson(stats)};
const $=id=>document.getElementById(id);
const fmtBytes=n=>n>=1073741824?(n/1073741824).toFixed(2)+' GB':n>=1048576?(n/1048576).toFixed(1)+' MB':(n/1024).toFixed(1)+' KB';
for(const key of ['scheduleMaxStorageMb','scheduleRetentionDays','scheduleMaxRunsPerSchedule','scheduleWarningPercent']) $(key).value=settings[key];
$('scheduleAutoCleanup').checked=settings.scheduleAutoCleanup;
function renderStats(value){$('fileCount').textContent=value.fileCount.toLocaleString();$('used').textContent=fmtBytes(value.totalBytes);$('scheduleCount').textContent=value.scheduleCount.toLocaleString();}
renderStats(stats);
document.querySelectorAll('nav button').forEach(button=>button.addEventListener('click',()=>{
 document.querySelectorAll('nav button').forEach(x=>x.classList.toggle('active',x===button));
 document.querySelectorAll('main section').forEach(x=>x.classList.toggle('hidden',x.id!=='tab-'+button.dataset.tab));
}));
$('save').onclick=()=>{
 const patch={};
 for(const key of ['scheduleMaxStorageMb','scheduleRetentionDays','scheduleMaxRunsPerSchedule','scheduleWarningPercent']) patch[key]=Number($(key).value);
 patch.scheduleAutoCleanup=$('scheduleAutoCleanup').checked;
 vscode.postMessage({type:'save',settings:patch});
};
$('cleanup').onclick=()=>{if(confirm('Dọn dẹp các file kết quả theo chính sách lưu trữ hiện tại?'))vscode.postMessage({type:'cleanup'});};
$('openVsSettings').onclick=()=>vscode.postMessage({type:'openVsSettings'});
window.addEventListener('message',event=>{
 const msg=event.data;
 if(msg.type==='saved'){$('status').textContent='Đã lưu cấu hình.';setTimeout(()=>$('status').textContent='',3500);}
 if(msg.type==='stats')renderStats(msg.stats);
 if(msg.type==='cleaned'){$('status').textContent='Đã xóa '+msg.deletedFiles+' file, giải phóng '+fmtBytes(msg.freedBytes)+'.';renderStats(msg.stats);}
 if(msg.type==='error')$('status').textContent=msg.message;
});
</script></body></html>`;
}

export function openSqlExtensionSettings(context: vscode.ExtensionContext): void {
    const panel = vscode.window.createWebviewPanel(
        'sqlExtensionSettings',
        'SQL Extension Settings',
        vscode.ViewColumn.One,
        { enableScripts: true, retainContextWhenHidden: true }
    );
    const nonce = [...Array(24)].map(() => Math.random().toString(36)[2] ?? 'x').join('');
    const refreshStats = async () => panel.webview.postMessage({ type: 'stats', stats: await getScheduleStorageStats() });
    void getScheduleStorageStats().then(stats => {
        panel.webview.html = renderHtml(nonce, getSqlExtensionSettings(), stats);
    });
    panel.webview.onDidReceiveMessage(async message => {
        try {
            if (message.type === 'save') {
                await updateSqlExtensionSettings(message.settings ?? {});
                panel.webview.postMessage({ type: 'saved' });
                await refreshStats();
            } else if (message.type === 'cleanup') {
                const result = await cleanupScheduleResults();
                panel.webview.postMessage({ type: 'cleaned', ...result, stats: await getScheduleStorageStats() });
            } else if (message.type === 'openVsSettings') {
                await vscode.commands.executeCommand('workbench.action.openSettings', '@ext:undefined_publisher.sql-vscode');
            }
        } catch (error) {
            panel.webview.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
        }
    }, undefined, context.subscriptions);
}
