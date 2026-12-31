import * as vscode from 'vscode';
import { selectDatabaseConfig, fetchTableList, fetchTableSchema, fetchPrimaryKeys, fetchForeignKeys, fetchIndexObjects } from '../sqlService';
import type { NamedSqlConfig } from '../database/types';
import { loadDisplayLabels } from '../database/displayLabels';

interface DesignerTable {
    name: string;
    columns: Array<{ name: string; type: string; nullable: boolean; identity: boolean; primaryKey: boolean }>;
    foreignKeys: Array<{ name: string; columns: string[]; referencedSchema?: string; referencedTable: string; referencedColumns: string[] }>;
    indexes: Array<{ name: string; columns: string[]; unique: boolean; primary: boolean }>;
}

export async function openSchemaDesigner(): Promise<void> {
    const cfg = await selectDatabaseConfig();
    if (!cfg) return;
    const panel = vscode.window.createWebviewPanel('sqlSchemaDesigner', 'Database Schema Designer', vscode.ViewColumn.Active, {
        enableScripts: true, retainContextWhenHidden: true
    });
    const tableNames = await fetchTableList(cfg);
    panel.webview.html = renderHtml(cfg, tableNames);
    panel.webview.onDidReceiveMessage(async message => {
        if (message.command === 'loadRelationships') {
            try {
                const relationships = await loadAllDatabaseRelationships(cfg, tableNames);
                void panel.webview.postMessage({ command: 'relationshipsLoaded', relationships });
            } catch (error) {
                void panel.webview.postMessage({ command: 'relationshipsLoaded', relationships: [], error: error instanceof Error ? error.message : String(error) });
            }
            return;
        }
        if (message.command !== 'loadSchema') return;
        const names: string[] = Array.isArray(message.tables)
            ? message.tables.filter((name: unknown): name is string => typeof name === 'string').slice(0, 40)
            : [];
        if (!names.length) {
            void panel.webview.postMessage({ command: 'schemaLoaded', tables: [], error: 'Chọn ít nhất một bảng.' });
            return;
        }
        try {
            const tables = await Promise.all(names.map((name: string) => loadDesignerTable(cfg, name)));
            void panel.webview.postMessage({ command: 'schemaLoaded', tables });
        } catch (error) {
            void panel.webview.postMessage({ command: 'schemaLoaded', tables: [], error: error instanceof Error ? error.message : String(error) });
        }
    });
}

interface DatabaseRelationship {
    kind: 'real' | 'virtual';
    name: string;
    sourceTable: string;
    sourceSchema?: string;
    sourceColumns: string[];
    targetTable: string;
    targetSchema?: string;
    targetDatabase?: string;
    targetColumns: string[];
}

async function loadAllDatabaseRelationships(
    cfg: NamedSqlConfig,
    tableNames: string[]
): Promise<DatabaseRelationship[]> {
    const results = await Promise.all(tableNames.map(async tableName => {
        const foreignKeys = await fetchForeignKeys(cfg, tableName);
        const parts = tableName.split('.');
        const sourceSchema = parts.length > 1 ? parts[parts.length - 2].replace(/[\[\]`"]/g, '') : undefined;
        const sourceTable = parts[parts.length - 1].replace(/[\[\]`"]/g, '');
        return foreignKeys.map(fk => ({
            kind: 'real' as const,
            name: fk.name,
            sourceTable,
            sourceSchema,
            sourceColumns: fk.columns,
            targetTable: fk.referencedTable,
            targetSchema: fk.referencedSchema,
            targetColumns: fk.referencedColumns
        }));
    }));
    const realRelationships = results.flat();
    const labels = await loadDisplayLabels(cfg);
    const virtualRelationships: DatabaseRelationship[] = [];
    for (const object of labels.objects) {
        if (object.database && object.database.trim().toLowerCase() !== String(cfg.database ?? '').trim().toLowerCase()) continue;
        for (const [columnName, column] of Object.entries(object.columns)) {
            const join = column.virtualJoin;
            if (!join) continue;
            const sourceParts = object.name.split('.');
            const sourceTable = sourceParts[sourceParts.length - 1];
            const sourceSchema = sourceParts.length > 1 ? sourceParts[sourceParts.length - 2] : undefined;
            const targetParts = join.table.split('.');
            const targetTable = targetParts[targetParts.length - 1];
            const targetSchema = targetParts.length > 1 ? targetParts[targetParts.length - 2] : undefined;
            virtualRelationships.push({
                kind: 'virtual',
                name: 'Virtual: ' + object.name + '.' + columnName,
                sourceTable,
                sourceSchema,
                sourceColumns: [columnName],
                targetTable,
                targetSchema,
                targetDatabase: join.database,
                targetColumns: [join.column ?? 'Id']
            });
        }
    }
    return [...realRelationships, ...virtualRelationships]
        .sort((a, b) =>
            (a.kind === b.kind ? 0 : a.kind === 'real' ? -1 : 1) ||
            (a.sourceSchema ?? '').localeCompare(b.sourceSchema ?? '') ||
            a.sourceTable.localeCompare(b.sourceTable) ||
            a.name.localeCompare(b.name)
        );
}

async function loadDesignerTable(cfg: NamedSqlConfig, name: string): Promise<DesignerTable> {
    const [schema, primaryKeys, foreignKeys, indexes] = await Promise.all([
        fetchTableSchema(cfg, name), fetchPrimaryKeys(cfg, name), fetchForeignKeys(cfg, name), fetchIndexObjects(cfg, name)
    ]);
    const pkColumns = new Set(primaryKeys.map(column => column.toLowerCase()));
    return {
        name,
        columns: schema.map(column => ({
            name: column.columnName, type: column.dataType, nullable: column.isNullable,
            identity: column.isIdentity, primaryKey: pkColumns.has(column.columnName.toLowerCase())
        })),
        foreignKeys: foreignKeys.map(fk => ({
            name: fk.name, columns: fk.columns, referencedSchema: fk.referencedSchema,
            referencedTable: fk.referencedTable, referencedColumns: fk.referencedColumns
        })),
        indexes: indexes.map(index => ({
            name: index.name, columns: index.columns, unique: index.isUnique, primary: Boolean(index.isPrimary)
        }))
    };
}

function renderHtml(cfg: NamedSqlConfig, tableNames: string[]): string {
    const nonce = getNonce();
    const provider = escapeHtml(cfg.provider ?? 'mssql');
    const connection = escapeHtml(String(cfg.name || cfg.server || cfg.database || 'Database'));
    const csp = "default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-" + nonce + "';";
    const serializedTables = JSON.stringify(tableNames).replace(/</g, '\\u003c');
    return '<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8">' +
    '<meta http-equiv="Content-Security-Policy" content="' + csp + '">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1.0"><title>Database Schema Designer</title>' +
    '<style>' +
    ':root{color-scheme:light dark;font-family:var(--vscode-font-family);color:var(--vscode-foreground);background:var(--vscode-editor-background)}' +
    '*{box-sizing:border-box}body{margin:0;padding:22px}.top{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}' +
    'h1{font-size:21px;margin:0 0 5px}.muted{color:var(--vscode-descriptionForeground);font-size:12px}' +
    '.toolbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:20px 0}input,button{font:inherit;border-radius:5px;padding:8px 11px;border:1px solid var(--vscode-input-border);background:var(--vscode-input-background);color:var(--vscode-input-foreground)}' +
    'input{min-width:230px}button{cursor:pointer;background:var(--vscode-button-background);color:var(--vscode-button-foreground);border:0}button.secondary{background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground)}' +
    '.layout{display:grid;grid-template-columns:minmax(230px,290px) 1fr;gap:18px;min-height:65vh}.sidebar,.canvas{border:1px solid var(--vscode-panel-border);border-radius:9px;background:var(--vscode-sideBar-background);padding:14px;min-width:0}' +
    '.sidebar h2,.canvas h2{font-size:13px;text-transform:uppercase;letter-spacing:.06em;margin:0 0 12px}.table-list{max-height:62vh;overflow:auto}.table-option{display:flex;gap:8px;padding:7px 5px;border-bottom:1px solid var(--vscode-panel-border);font-size:13px;align-items:center}.table-option input{min-width:0}' +
    '.canvas{background:var(--vscode-editor-background);overflow:auto}.empty{display:grid;place-items:center;min-height:50vh;color:var(--vscode-descriptionForeground);text-align:center}.diagram{display:flex;flex-wrap:wrap;align-items:flex-start;gap:16px;padding:8px 2px}' +
    '.entity{width:265px;flex:0 0 265px;border:1px solid var(--vscode-panel-border);border-radius:8px;overflow:hidden;background:var(--vscode-editorWidget-background);box-shadow:0 3px 12px #0002}.entity-head{padding:10px 12px;background:var(--vscode-titleBar-activeBackground);border-bottom:1px solid var(--vscode-panel-border);font-weight:600;display:flex;justify-content:space-between;gap:8px}' +
    '.pill{font-size:10px;color:var(--vscode-descriptionForeground);font-weight:400}.col{display:grid;grid-template-columns:18px minmax(0,1fr) auto;gap:6px;padding:6px 10px;border-bottom:1px solid var(--vscode-panel-border);font-size:12px}.col:last-child{border:0}.key{color:var(--vscode-charts-yellow);font-weight:700}.type{color:var(--vscode-descriptionForeground);font-size:11px}' +
    '.relations{margin-top:18px;padding:12px;border:1px solid var(--vscode-panel-border);border-radius:8px}.relation{font-size:12px;padding:7px 0;border-bottom:1px solid var(--vscode-panel-border)}.relation:last-child{border:0}.status{margin:10px 0;color:var(--vscode-descriptionForeground);font-size:12px}.error{color:var(--vscode-errorForeground)}' +
    '.relationship-section{margin-top:18px}.relationship-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.relationship-heading h2{margin:0}.relationship-diagram{display:grid;gap:9px;margin-top:12px}.relationship-edge{display:grid;grid-template-columns:minmax(130px,1fr) minmax(160px,1.2fr) minmax(130px,1fr);align-items:center;gap:10px;padding:10px;border:1px solid var(--vscode-panel-border);border-radius:8px;background:var(--vscode-editorWidget-background)}.relationship-node{padding:9px 10px;border:1px solid var(--vscode-panel-border);border-radius:6px;min-width:0}.relationship-node strong{display:block;overflow-wrap:anywhere}.relationship-node small{color:var(--vscode-descriptionForeground)}.relationship-link{text-align:center;min-width:0}.relationship-link .line{height:0;border-top:2px solid var(--vscode-charts-blue);position:relative;margin:8px 0}.relationship-link.virtual .line{border-top-style:dashed;border-color:var(--vscode-charts-orange)}.relationship-link .line:after{content:"";position:absolute;right:0;top:-5px;width:7px;height:7px;border-top:2px solid currentColor;border-right:2px solid currentColor;transform:rotate(45deg)}.relationship-link small{display:block;overflow-wrap:anywhere;color:var(--vscode-descriptionForeground)}.legend{display:flex;gap:16px;flex-wrap:wrap;font-size:12px;color:var(--vscode-descriptionForeground)}.legend span:before{content:"";display:inline-block;width:22px;border-top:2px solid var(--vscode-charts-blue);margin:0 6px 3px 0}.legend .virtual:before{border-top-style:dashed;border-color:var(--vscode-charts-orange)}' +
    '@media(max-width:760px){.layout{grid-template-columns:1fr}.table-list{max-height:30vh}.entity{width:100%;flex-basis:100%}.relationship-edge{grid-template-columns:1fr;gap:7px}.relationship-link .line{margin:5px 0}.relationship-link .line:after{right:calc(50% - 4px);transform:rotate(135deg)}}' +
    '</style></head><body>' +
    '<header class="top"><div><h1>Database Schema Designer</h1><div class="muted">' + connection + ' · ' + provider + ' · Chế độ xem metadata (read-only)</div><div class="muted">Database Relationships đọc Foreign Key thật từ database. Virtual Join là cấu hình riêng, không được trộn với constraint.</div></div><div class="muted">Tối đa 40 bảng mỗi lần dựng sơ đồ</div></header>' +
    '<div class="toolbar"><input id="search" type="search" placeholder="Tìm bảng..."><button id="selectVisible" class="secondary">Chọn kết quả</button><button id="clear" class="secondary">Bỏ chọn</button><button id="build">Dựng sơ đồ</button><button id="loadRelationships" class="secondary">Tải Relationship Diagram</button></div>' +
    '<div class="layout"><aside class="sidebar"><h2>Tables</h2><div id="tableList" class="table-list"></div></aside><main class="canvas"><h2>Schema diagram</h2><div id="status" class="status">Chọn bảng bên trái rồi nhấn Dựng sơ đồ.</div><div id="diagram" class="empty">Chọn bảng rồi nhấn Dựng sơ đồ để xem cấu trúc cột và khóa.</div><section class="relations relationship-section"><div class="relationship-heading"><h2>Relationship Diagram</h2><div class="legend"><span>Foreign Key thật</span><span class="virtual">Virtual Join</span></div></div><div id="relationshipDiagram" class="relationship-diagram"><div class="muted">Nhấn “Tải Relationship Diagram” để đọc các quan hệ trong database và Virtual Join đã cấu hình.</div></div></section><div id="relations"></div></main></div>' +
    '<script nonce="' + nonce + '">' +
    'const vscode=acquireVsCodeApi();const tableNames=' + serializedTables + ';' +
    'const list=document.getElementById("tableList"),search=document.getElementById("search"),statusEl=document.getElementById("status"),diagram=document.getElementById("diagram"),relations=document.getElementById("relations"),relationshipDiagram=document.getElementById("relationshipDiagram");' +
    'document.getElementById("loadRelationships").addEventListener("click",()=>{statusEl.className="status";statusEl.textContent="Đang đọc Foreign Key trên toàn bộ database...";vscode.postMessage({command:"loadRelationships"});});' +
    'function esc(v){return String(v??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\\"":"&quot;"}[c]));}' +
    'function renderList(){const q=search.value.trim().toLowerCase(),visible=tableNames.filter(n=>n.toLowerCase().includes(q));list.innerHTML=visible.map(name=>"<label class=\\"table-option\\"><input type=\\"checkbox\\" value=\\""+esc(name)+"\\"><span>"+esc(name)+"</span></label>").join("")||"<div class=\\"status\\">Không tìm thấy bảng.</div>";}' +
    'renderList();search.addEventListener("input",renderList);' +
    'document.getElementById("selectVisible").addEventListener("click",()=>list.querySelectorAll("input[type=checkbox]").forEach(x=>x.checked=true));' +
    'document.getElementById("clear").addEventListener("click",()=>list.querySelectorAll("input[type=checkbox]").forEach(x=>x.checked=false));' +
    'document.getElementById("build").addEventListener("click",()=>{const tables=[...list.querySelectorAll("input:checked")].map(x=>x.value);if(!tables.length){statusEl.textContent="Hãy chọn ít nhất một bảng.";return;}statusEl.textContent="Đang tải columns, keys, foreign keys và indexes...";diagram.className="";diagram.innerHTML="";vscode.postMessage({command:"loadSchema",tables});});' +
    'window.addEventListener("message",event=>{const m=event.data;if(m.command==="relationshipsLoaded"){if(m.error){statusEl.className="status error";statusEl.textContent=m.error;relationshipDiagram.innerHTML="<div class=\\"error\\">"+esc(m.error)+"</div>";return;}const items=m.relationships||[];statusEl.className="status";statusEl.textContent=items.filter(r=>r.kind==="real").length+" Foreign Key thật · "+items.filter(r=>r.kind==="virtual").length+" Virtual Foreign Key";relationshipDiagram.innerHTML=items.length?items.map(r=>{const source=(r.sourceSchema?r.sourceSchema+".":"")+r.sourceTable,target=(r.targetSchema?r.targetSchema+".":"")+r.targetTable,virtual=r.kind==="virtual";return "<div class=\\"relationship-edge\\"><div class=\\"relationship-node\\"><strong>"+esc(source)+"</strong><small>"+esc((r.sourceColumns||[]).join(", "))+"</small></div><div class=\\"relationship-link "+(virtual?"virtual":"real")+"\\"><small>"+esc(r.name)+"</small><div class=\\"line\\"></div><small>"+(virtual?"VIRTUAL FOREIGN KEY":"FOREIGN KEY")+"</small></div><div class=\\"relationship-node\\"><strong>"+esc(target)+"</strong><small>"+esc((r.targetColumns||[]).join(", "))+(r.targetDatabase?" · "+esc(r.targetDatabase):"")+"</small></div></div>";}).join(""):"<div class=\\"muted\\">Chưa có Foreign Key thật hoặc Virtual Foreign Key được cấu hình.</div>";relations.innerHTML="";return;}if(m.command!=="schemaLoaded")return;if(m.error){statusEl.className="status error";statusEl.textContent=m.error;return;}const tables=m.tables||[];statusEl.className="status";statusEl.textContent=tables.length+" bảng · "+tables.reduce((n,t)=>n+t.columns.length,0)+" cột";diagram.className="diagram";' +
    'diagram.innerHTML=tables.map(t=>"<section class=\\"entity\\"><div class=\\"entity-head\\"><span>"+esc(t.name)+"</span><span class=\\"pill\\">"+t.columns.length+" cols</span></div>"+t.columns.map(c=>"<div class=\\"col\\"><span class=\\"key\\">"+(c.primaryKey?"PK":c.identity?"ID":"")+"</span><span>"+esc(c.name)+(c.nullable?"":" <b>*</b>")+"</span><span class=\\"type\\">"+esc(c.type)+"</span></div>").join("")+"<div class=\\"muted\\" style=\\"padding:8px 10px\\">"+t.indexes.length+" indexes · "+t.foreignKeys.length+" foreign keys</div></section>").join("");' +
    'const known=new Set(tables.map(t=>t.name.toLowerCase())),links=[];tables.forEach(t=>(t.foreignKeys||[]).forEach(f=>{const target=(f.referencedSchema?f.referencedSchema+".":"")+f.referencedTable;links.push({source:t.name,target,columns:f.columns,refs:f.referencedColumns,inside:known.has(target.toLowerCase())||known.has(f.referencedTable.toLowerCase())});}));' +
    'relations.innerHTML="<section class=\\"relations\\"><h2>Relationships</h2>"+(links.length?links.map(r=>"<div class=\\"relation\\">"+esc(r.source)+" ("+esc(r.columns.join(", "))+") → "+esc(r.target)+" ("+esc(r.refs.join(", "))+")"+(r.inside?"":" <span class=\\"pill\\">ngoài sơ đồ</span>")+"</div>").join(""):"<div class=\\"muted\\">Không tìm thấy foreign key được khai báo cho các bảng đã chọn.</div>")+"</section>";});' +
    '</script></body></html>';
}

function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
}
function getNonce(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    return Array.from({ length: 32 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}
