import * as vscode from 'vscode';
import {
    deleteQueryHistoryEntry,
    getQueryHistory,
    setQueryFavorite,
    type QueryHistoryEntry
} from '../database/queryHistory';

function json(value: unknown): string {
    return (JSON.stringify(value) ?? 'null')
        .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

function render(nonce: string, entries: QueryHistoryEntry[]): string {
    return `<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<title>Query History</title><style>
*{box-sizing:border-box}body{margin:0;padding:24px 28px;background:var(--vscode-editor-background);color:var(--vscode-foreground);font:13px var(--vscode-font-family)}
main{max-width:1250px;margin:auto}.head{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:20px}h1{font-size:22px;margin:0 0 4px}h2{font-size:14px;margin:0}.muted{color:var(--vscode-descriptionForeground)}.small{font-size:11px}
button,input,select{font:inherit;border:1px solid var(--vscode-dropdown-border);border-radius:5px;padding:7px 9px;background:var(--vscode-dropdown-background);color:var(--vscode-dropdown-foreground)}
button{cursor:pointer;background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground)}button:hover{filter:brightness(1.12)}button.primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}button.star{font-size:16px;padding:3px 7px;color:var(--vscode-editorWarning-foreground)}
.toolbar{display:flex;gap:8px;flex-wrap:wrap}.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:18px}.metric{border:1px solid var(--vscode-panel-border);background:var(--vscode-sideBar-background);border-radius:7px;padding:12px}.metric strong{display:block;font-size:22px}.metric span{font-size:11px;color:var(--vscode-descriptionForeground)}
.panel{border:1px solid var(--vscode-panel-border);border-radius:8px;overflow:hidden}.panel-head{display:flex;justify-content:space-between;align-items:center;padding:12px;border-bottom:1px solid var(--vscode-panel-border);gap:10px}.filters{display:flex;gap:8px;flex-wrap:wrap}input{min-width:230px}table{width:100%;border-collapse:collapse}th,td{padding:10px 12px;text-align:left;vertical-align:top;border-bottom:1px solid var(--vscode-panel-border)}th{font-size:11px;color:var(--vscode-descriptionForeground);background:var(--vscode-sideBar-background)}tr:last-child td{border-bottom:0}.sql{font-family:var(--vscode-editor-font-family);white-space:pre-wrap;overflow-wrap:anywhere;max-width:560px}.sub{margin-top:5px;font-size:11px;color:var(--vscode-descriptionForeground)}.ok{color:var(--vscode-testing-iconPassed)}.err{color:var(--vscode-errorForeground)}.actions{display:flex;gap:5px;flex-wrap:wrap}.actions button{padding:4px 7px;font-size:11px}.empty{text-align:center;padding:28px;color:var(--vscode-descriptionForeground)}
@media(max-width:720px){body{padding:14px}.head{align-items:flex-start;flex-direction:column}.metrics{grid-template-columns:repeat(2,1fr)}input{min-width:150px}}
</style></head><body><main>
<header class="head"><div><h1>Query History & Favorites</h1><div class="muted small">Lịch sử thực thi SQL và các câu lệnh yêu thích.</div></div><div class="toolbar"><button id="refresh">↻ Làm mới</button><button id="clear">Xóa lịch sử</button></div></header>
<div class="metrics" id="metrics"></div>
<section class="panel"><div class="panel-head"><h2>Truy vấn đã chạy</h2><div class="filters"><input id="search" placeholder="Tìm SQL, database, connection..."><select id="status"><option value="all">Mọi trạng thái</option><option value="success">Thành công</option><option value="error">Lỗi</option><option value="cancelled">Đã hủy</option></select><select id="view"><option value="all">Tất cả truy vấn</option><option value="favorites">Chỉ Favorites</option></select></div></div><div style="overflow:auto" id="table"></div></section>
</main><script nonce="${nonce}">
const vscode=acquireVsCodeApi();let entries=${json(entries)};
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=v=>new Date(v).toLocaleString();
function render(){
const fav=entries.filter(x=>x.favorite).length,ok=entries.filter(x=>x.status==='success').length,err=entries.filter(x=>x.status==='error').length;
$('metrics').innerHTML=[['Tổng truy vấn',entries.length],['Favorites',fav],['Thành công',ok],['Lỗi',err]].map(x=>'<div class="metric"><strong>'+x[1]+'</strong><span>'+x[0]+'</span></div>').join('');
const q=$('search').value.toLowerCase(),status=$('status').value,view=$('view').value;
const rows=entries.filter(x=>(status==='all'||x.status===status)&&(view==='all'||x.favorite)&&[x.sql,x.connection,x.database||'',x.error||''].join(' ').toLowerCase().includes(q));
$('table').innerHTML=rows.length?'<table><thead><tr><th>SQL</th><th>Kết nối</th><th>Thời gian</th><th>Kết quả</th><th>Thao tác</th></tr></thead><tbody>'+rows.map(x=>{
const key=encodeURIComponent(JSON.stringify({sql:x.sql,connection:x.connection,timestamp:x.timestamp}));
return '<tr><td><div class="sql">'+esc(x.sql)+'</div>'+(x.error?'<div class="sub err">'+esc(x.error)+'</div>':'')+'</td><td>'+esc(x.connection)+'<div class="sub">'+esc(x.database||'')+'</div></td><td>'+date(x.timestamp)+'</td><td class="'+(x.status==='success'?'ok':x.status==='error'?'err':'muted')+'">'+(x.status==='success'?'Thành công':x.status==='error'?'Lỗi':'Đã hủy')+(x.rowCount!==undefined?'<div class="sub">'+x.rowCount+' dòng</div>':'')+'</td><td><div class="actions"><button class="star" data-action="favorite" data-key="'+key+'" title="Favorite">'+(x.favorite?'★':'☆')+'</button><button data-action="open" data-key="'+key+'">Mở</button><button class="primary" data-action="run" data-key="'+key+'">Chạy lại</button><button data-action="delete" data-key="'+key+'">Xóa</button></div></td></tr>';
}).join('')+'</tbody></table>':'<div class="empty">Không có truy vấn phù hợp.</div>';
}
$('table').addEventListener('click',e=>{const b=e.target.closest('button[data-action]');if(!b)return;vscode.postMessage({type:'action',action:b.dataset.action,target:JSON.parse(decodeURIComponent(b.dataset.key))})});
$('search').oninput=render;$('status').onchange=render;$('view').onchange=render;
$('refresh').onclick=()=>vscode.postMessage({type:'refresh'});
$('clear').onclick=()=>{if(confirm('Xóa toàn bộ lịch sử truy vấn? Favorites cũng sẽ bị xóa.'))vscode.postMessage({type:'clear'})};
window.addEventListener('message',e=>{if(e.data.type==='data'){entries=e.data.entries;render()}});render();
</script></body></html>`;
}

export function openQueryHistoryDashboard(context: vscode.ExtensionContext): void {
    const panel=vscode.window.createWebviewPanel('sqlQueryHistory','Query History & Favorites',vscode.ViewColumn.One,{enableScripts:true,retainContextWhenHidden:true});
    const nonce=[...Array(24)].map(()=>Math.random().toString(36)[2]??'x').join('');
    const refresh=()=>panel.webview.postMessage({type:'data',entries:getQueryHistory()});
    panel.webview.html=render(nonce,getQueryHistory());
    panel.webview.onDidReceiveMessage(async message=>{
        try{
            if(message.type==='refresh'){refresh();return}
            if(message.type==='clear'){
                const answer=await vscode.window.showWarningMessage('Xóa toàn bộ Query History?',{modal:true},'Xóa');
                if(answer==='Xóa'){const {clearQueryHistory}=await import('../database/queryHistory');await clearQueryHistory()}
                refresh();return;
            }
            if(message.type!=='action'||!message.target)return;
            const target=message.target as Pick<QueryHistoryEntry,'sql'|'connection'|'timestamp'>;
            const entry=getQueryHistory().find(x=>x.sql===target.sql&&x.connection===target.connection&&x.timestamp===target.timestamp);
            if(!entry){refresh();return}
            if(message.action==='favorite')await setQueryFavorite(target,!entry.favorite);
            else if(message.action==='delete')await deleteQueryHistoryEntry(target);
            else if(message.action==='open')await vscode.commands.executeCommand('sql-table-reader.openQueryFromHistory',entry,false);
            else if(message.action==='run')await vscode.commands.executeCommand('sql-table-reader.openQueryFromHistory',entry,true);
            refresh();
        }catch(error){vscode.window.showErrorMessage(error instanceof Error?error.message:String(error));refresh()}
    },undefined,context.subscriptions);
}
