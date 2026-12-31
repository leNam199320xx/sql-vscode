import * as vscode from 'vscode';
import * as XLSX from 'xlsx';
import {
    selectDatabaseConfig,
    fetchTableList,
    fetchTableSchema,
    fetchPrimaryKeys,
    saveTableChanges
} from '../sqlService';
import type { NamedSqlConfig, ColumnSchema } from '../database/types';

interface ImportPreview {
    headers: string[];
    rows: Record<string, unknown>[];
    fileName: string;
}

export async function openDataImportWizard(): Promise<void> {
    const cfg = await selectDatabaseConfig();
    if (!cfg) return;

    const file = await vscode.window.showOpenDialog({
        canSelectMany: false,
        canSelectFiles: true,
        canSelectFolders: false,
        filters: { 'Data files': ['csv', 'json', 'xlsx', 'xls'] },
        openLabel: 'Chọn file dữ liệu'
    });
    if (!file?.[0]) return;

    let preview: ImportPreview;
    try {
        preview = await readImportFile(file[0]);
    } catch (error) {
        void vscode.window.showErrorMessage('Không đọc được file: ' + getError(error));
        return;
    }
    if (!preview.headers.length || !preview.rows.length) {
        void vscode.window.showWarningMessage('File không có dữ liệu hoặc không xác định được header.');
        return;
    }

    const tables = await fetchTableList(cfg);
    if (!tables.length) {
        void vscode.window.showWarningMessage('Database không có bảng để import.');
        return;
    }

    const panel = vscode.window.createWebviewPanel(
        'sqlDataImportWizard',
        'Data Import Wizard',
        vscode.ViewColumn.Active,
        { enableScripts: true, retainContextWhenHidden: true }
    );
    panel.webview.html = renderHtml(cfg, tables, preview);
    let importing = false;

    panel.webview.onDidReceiveMessage(async message => {
        if (message.command === 'loadColumns') {
            const requestedTable = typeof message.table === 'string' ? message.table : '';
            if (!tables.includes(requestedTable)) return;
            try {
                const columns = await fetchTableSchema(cfg, requestedTable);
                void panel.webview.postMessage({ command: 'tableColumns', table: requestedTable, columns: columns.filter(column => !column.isIdentity && !column.isComputed && !column.isRowVersion).map(column => ({ name: column.columnName })) });
            } catch (error) {
                void panel.webview.postMessage({ command: 'tableColumns', table: requestedTable, error: getError(error) });
            }
            return;
        }
        if (message.command !== 'import' || importing) return;
        const tableName = typeof message.table === 'string' ? message.table : '';
        const mapping = Array.isArray(message.mapping) ? message.mapping : [];
        const batchSize = Math.max(50, Math.min(500, Number(message.batchSize) || 250));
        if (!tables.includes(tableName)) {
            void panel.webview.postMessage({ command: 'importResult', error: 'Bảng đích không hợp lệ.' });
            return;
        }

        const mapped: Array<{ source: string; target: string }> = [];
        for (const item of mapping) {
            if (item && typeof item.source === 'string' && typeof item.target === 'string' &&
                preview.headers.includes(item.source) && item.target) {
                mapped.push({ source: item.source, target: item.target });
            }
        }
        if (!mapped.length || new Set(mapped.map(x => x.target)).size !== mapped.length) {
            void panel.webview.postMessage({ command: 'importResult', error: 'Mapping phải có ít nhất một cột và không được trùng cột đích.' });
            return;
        }

        importing = true;
        try {
            const schema = await fetchTableSchema(cfg, tableName);
            const primaryKeys = await fetchPrimaryKeys(cfg, tableName);
            const schemaByName = new Map(schema.map(column => [column.columnName.toLowerCase(), column]));
            for (const item of mapped) {
                if (!schemaByName.has(item.target.toLowerCase())) {
                    throw new Error('Cột đích không tồn tại: ' + item.target);
                }
                const column = schemaByName.get(item.target.toLowerCase())!;
                if (column.isIdentity || column.isComputed || column.isRowVersion) {
                    throw new Error('Không thể import trực tiếp vào cột tự sinh: ' + item.target);
                }
            }
            const mappedTargets = new Set(mapped.map(item => item.target.toLowerCase()));
            const missingRequired = schema.filter(column => !column.isNullable && !column.hasDefault &&
                !column.isIdentity && !column.isComputed && !column.isRowVersion &&
                !mappedTargets.has(column.columnName.toLowerCase()));
            if (missingRequired.length) {
                throw new Error('Thiếu mapping cho cột bắt buộc: ' + missingRequired.map(column => column.columnName).join(', '));
            }

            const rows = preview.rows.map((sourceRow, index) => {
                const targetRow: Record<string, unknown> = {};
                for (const item of mapped) {
                    const column = schemaByName.get(item.target.toLowerCase())!;
                    const value = sourceRow[item.source];
                    if (value === undefined || value === null || value === '') {
                        if (column.isNullable || column.hasDefault) continue;
                        if (primaryKeys.some(pk => pk.toLowerCase() === item.target.toLowerCase())) {
                            throw new Error('Dòng ' + (index + 2) + ': thiếu giá trị Primary Key "' + item.target + '".');
                        }
                    }
                    targetRow[item.target] = value === undefined ? null : value;
                }
                return targetRow;
            }).filter(row => Object.keys(row).length > 0);

            if (!rows.length) throw new Error('Không có dòng hợp lệ để import.');
            await vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification,
                title: 'Import dữ liệu vào ' + tableName,
                cancellable: false
            }, async progress => {
                let inserted = 0;
                for (let offset = 0; offset < rows.length; offset += batchSize) {
                    const batch = rows.slice(offset, offset + batchSize);
                    const result = await saveTableChanges(
                        cfg,
                        tableName,
                        { creates: batch, edits: [], deletes: [] },
                        schema,
                        primaryKeys
                    );
                    inserted += result.inserted;
                    progress.report({
                        increment: batch.length / rows.length * 100,
                        message: inserted.toLocaleString('vi-VN') + '/' + rows.length.toLocaleString('vi-VN') + ' dòng'
                    });
                    void panel.webview.postMessage({ command: 'importProgress', inserted, total: rows.length });
                }
                void panel.webview.postMessage({ command: 'importResult', inserted, total: rows.length });
            });
        } catch (error) {
            void panel.webview.postMessage({ command: 'importResult', error: getError(error) });
        } finally {
            importing = false;
        }
    });
}

async function readImportFile(uri: vscode.Uri): Promise<ImportPreview> {
    const bytes = await vscode.workspace.fs.readFile(uri);
    const extension = uri.path.split('.').pop()?.toLowerCase();
    let data: Record<string, unknown>[];
    if (extension === 'json') {
        const parsed: unknown = JSON.parse(new TextDecoder('utf-8').decode(bytes));
        const records = Array.isArray(parsed) ? parsed :
            parsed && typeof parsed === 'object' && Array.isArray((parsed as { data?: unknown }).data)
                ? (parsed as { data: unknown[] }).data : [];
        if (!records.length || records.some(item => !item || typeof item !== 'object' || Array.isArray(item))) {
            throw new Error('JSON phải là một mảng object hoặc object có thuộc tính data là mảng object.');
        }
        data = records as Record<string, unknown>[];
    } else {
        const workbook = XLSX.read(new Uint8Array(bytes), { type: 'array', cellDates: true, raw: true });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        if (!sheet) throw new Error('Không tìm thấy worksheet.');
        data = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null, raw: true });
    }
    const headers = [...new Set(data.flatMap(row => Object.keys(row)))];
    return { headers, rows: data, fileName: uri.path.split('/').pop() || 'data-file' };
}

function renderHtml(cfg: NamedSqlConfig, tables: string[], preview: ImportPreview): string {
    const nonce = getNonce();
    const provider = escapeHtml(cfg.provider ?? 'mssql');
    const connection = escapeHtml(String(cfg.name || cfg.server || cfg.database || 'Database'));
    const serialized = JSON.stringify({ tables, headers: preview.headers, rows: preview.rows.slice(0, 8), total: preview.rows.length, fileName: preview.fileName }).replace(/</g, '\\u003c');
    const csp = "default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-" + nonce + "';";
    return '<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="' + csp + '">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>Data Import Wizard</title><style>' +
    ':root{color-scheme:light dark;font-family:var(--vscode-font-family);color:var(--vscode-foreground);background:var(--vscode-editor-background)}*{box-sizing:border-box}body{padding:22px;margin:0}' +
    'h1{font-size:21px;margin:0 0 5px}.muted{color:var(--vscode-descriptionForeground);font-size:12px}.card{border:1px solid var(--vscode-panel-border);border-radius:9px;padding:16px;margin-top:16px;background:var(--vscode-sideBar-background)}' +
    '.row{display:flex;gap:12px;align-items:end;flex-wrap:wrap}.field{display:flex;flex-direction:column;gap:6px;min-width:220px}label{font-size:12px;color:var(--vscode-descriptionForeground)}select,input,button{font:inherit;border-radius:5px;padding:8px 10px;border:1px solid var(--vscode-input-border);background:var(--vscode-input-background);color:var(--vscode-input-foreground)}button{cursor:pointer;border:0;background:var(--vscode-button-background);color:var(--vscode-button-foreground)}button:disabled{opacity:.5;cursor:not-allowed}' +
    'table{border-collapse:collapse;width:100%;font-size:12px;margin-top:12px}th,td{padding:8px;border-bottom:1px solid var(--vscode-panel-border);text-align:left}th{color:var(--vscode-descriptionForeground)}.mapping{display:grid;grid-template-columns:minmax(140px,1fr) 30px minmax(140px,1fr);gap:8px;align-items:center;margin:8px 0}.mapping select{width:100%}.status{margin-top:12px;font-size:12px;white-space:pre-wrap}.error{color:var(--vscode-errorForeground)}.success{color:var(--vscode-testing-iconPassed)}' +
    '</style></head><body><h1>Data Import Wizard</h1><div class="muted">' + connection + ' · ' + provider + ' · ' + escapeHtml(preview.fileName) + ' · ' + preview.rows.length.toLocaleString('vi-VN') + ' dòng</div>' +
    '<section class="card"><h2>1. Chọn bảng đích</h2><div class="row"><div class="field"><label for="table">Database table</label><select id="table">' + tables.map(t => '<option value="' + escapeHtml(t) + '">' + escapeHtml(t) + '</option>').join('') + '</select></div><div class="field"><label for="batch">Batch size</label><select id="batch"><option value="100">100</option><option value="250" selected>250</option><option value="500">500</option></select></div></div></section>' +
    '<section class="card"><h2>2. Mapping cột</h2><div class="muted">Chọn cột nguồn tương ứng với cột đích. Có thể bỏ qua cột không cần import.</div><div id="mapping"></div></section>' +
    '<section class="card"><h2>3. Preview dữ liệu</h2><div id="preview"></div><div class="muted">Hiển thị tối đa 8 dòng đầu tiên.</div></section>' +
    '<section class="card"><div class="row"><button id="import">Import dữ liệu</button><span class="muted">Dữ liệu được ghi theo từng batch; batch đã commit sẽ không tự rollback nếu batch sau lỗi.</span></div><div id="status" class="status"></div></section>' +
    '<script nonce="' + nonce + '">const vscode=acquireVsCodeApi(),data=' + serialized + ';const mapping=document.getElementById("mapping"),table=document.getElementById("table"),status=document.getElementById("status"),button=document.getElementById("import");' +
    'function esc(v){return String(v??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\\"":"&quot;"}[c]));}' +
    'let targetColumns=[];function renderMapping(){mapping.innerHTML=data.headers.map(h=>"<div class=\"mapping\"><div><b>"+esc(h)+"</b></div><span>→</span><select data-source=\""+esc(h)+"\"><option value=\"\">-- Bỏ qua --</option>"+targetColumns.map(x=>"<option value=\""+esc(x.name)+"\" "+(x.name.toLowerCase()===h.toLowerCase()?"selected":"")+">"+esc(x.name)+"</option>").join("")+"</select></div>").join("");}' +
    'function renderPreview(){const rows=data.rows;document.getElementById("preview").innerHTML="<div style=\\"overflow:auto\\"><table><thead><tr>"+data.headers.map(h=>"<th>"+esc(h)+"</th>").join("")+"</tr></thead><tbody>"+rows.map(r=>"<tr>"+data.headers.map(h=>"<td>"+esc(r[h]===null?"NULL":r[h])+"</td>").join("")+"</tr>").join("")+"</tbody></table></div>";}' +
    'renderPreview();vscode.postMessage({command:"loadColumns",table:table.value});table.addEventListener("change",()=>{mapping.textContent="Đang tải metadata bảng...";vscode.postMessage({command:"loadColumns",table:table.value});});button.addEventListener("click",()=>{const pairs=[...mapping.querySelectorAll("select")].filter(s=>s.value).map(s=>({source:s.dataset.source,target:s.value}));if(!pairs.length){status.textContent="Chọn mapping trước khi import.";return;}if(!confirm("Xác nhận import "+data.total+" dòng vào "+table.value+"?"))return;button.disabled=true;status.className="status";status.textContent="Đang import...";vscode.postMessage({command:"import",table:table.value,mapping:pairs,batchSize:Number(document.getElementById("batch").value)});});' +
    'window.addEventListener("message",e=>{const m=e.data;if(m.command==="tableColumns"){if(m.error){mapping.textContent="Không tải được metadata: "+m.error;return;}if(m.table!==table.value)return;targetColumns=m.columns||[];renderMapping();}if(m.command==="importProgress"){status.textContent="Đã ghi "+m.inserted+"/"+m.total+" dòng...";}if(m.command==="importResult"){button.disabled=false;if(m.error){status.className="status error";status.textContent="Import thất bại: "+m.error;}else{status.className="status success";status.textContent="Import thành công: "+m.inserted+"/"+m.total+" dòng.";}}});</script></body></html>';
}

function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
}
function getNonce(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    return Array.from({ length: 32 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

function getError(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
