import { ColumnSchema } from '../sqlService';
import { getGridStyles } from './gridStyles';
import { getGridScript } from './gridScript';

export function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function buildTableHeader(
    columns: string[],
    pkSet: Set<string>,
    schemaMap: Record<string, ColumnSchema>,
    isReadOnly: boolean
): string {
    const headerCells = columns.map(col => {
        const lowerCol = col.toLowerCase();
        const isPk = pkSet.has(lowerCol);
        const isId = schemaMap[lowerCol]?.isIdentity;
        const dtype = schemaMap[lowerCol]?.dataType || '';
        return `<th title="${escapeHtml(dtype)}">${isPk ? '🔑 ' : ''}${escapeHtml(col)}${isId ? ' (ID)' : ''}</th>`;
    });

    const chkHeader = `<th class="chk-col"><input type="checkbox" id="selectAllChk" title="Chọn/Bỏ chọn tất cả dòng" onchange="toggleSelectAllRows(this)" /></th>`;
    const actionHeader = isReadOnly ? '' : `<th class="action-col">Thao tác</th>`;
    return `${chkHeader}${actionHeader}${headerCells.join('')}`;
}

function buildTableRows(
    rows: any[],
    columns: string[],
    pkSet: Set<string>,
    schemaMap: Record<string, ColumnSchema>,
    isReadOnly: boolean
): string {
    return rows
        .map((row, rowIndex) => {
            const chkCell = `<td class="chk-col"><input type="checkbox" class="row-chk" data-row-index="${rowIndex}" onchange="onRowCheckboxChange(${rowIndex}, this)" /></td>`;

            const actionCell = isReadOnly
                ? ''
                : `<td class="action-col">
                    <button class="icon-btn" title="Nhân bản dòng này (Clone)" onclick="cloneRow(${rowIndex})">📋</button>
                    <button class="icon-btn" title="Sinh SQL (SELECT/INSERT/UPDATE/DELETE) cho dòng này" onclick="generateSqlForSingleRow(${rowIndex})">🧾</button>
                    <button class="icon-btn danger" title="Xóa dòng này (Delete)" onclick="toggleDeleteRow(${rowIndex})">🗑️</button>
                   </td>`;

            const cells = columns.map(col => {
                const lowerCol = col.toLowerCase();
                const isPk = pkSet.has(lowerCol);
                const isId = schemaMap[lowerCol]?.isIdentity || false;
                const dtype = schemaMap[lowerCol]?.dataType || '';
                const val = row[col];

                let displayVal = '';
                let isNull = false;

                if (val === null || val === undefined) {
                    displayVal = 'NULL';
                    isNull = true;
                } else if (val instanceof Date) {
                    displayVal = val.toISOString();
                } else if (typeof val === 'object') {
                    displayVal = JSON.stringify(val);
                } else {
                    displayVal = String(val);
                }

                const isLocked = isReadOnly || isPk || isId;
                const classes = [
                    isNull ? 'null-val' : '',
                    isLocked ? (isReadOnly ? '' : 'pk-cell') : 'editable-cell'
                ].filter(Boolean).join(' ');

                return `<td class="${classes}" data-row="${rowIndex}" data-col="${escapeHtml(col)}" data-dtype="${escapeHtml(dtype)}" data-locked="${isLocked}">${escapeHtml(displayVal)}</td>`;
            }).join('');

            return `<tr data-row-index="${rowIndex}">${chkCell}${actionCell}${cells}</tr>`;
        })
        .join('');
}

export function renderGridHtml(
    title: string,
    rows: any[],
    fromCache: boolean,
    timestamp: number,
    primaryKeys: string[] = [],
    schemas: ColumnSchema[] = [],
    currentQuery: string = '',
    isReadOnly: boolean = false, // <-- Thêm cờ phân biệt chế độ xem Query thuần túy
    tableNames: string[] = [],
    tableName: string = ''
): string {
    const timeStr = new Date(timestamp).toLocaleTimeString('vi-VN');
    const badgeHtml = fromCache
        ? `<span class="badge cache">⚡ Từ Cache (${timeStr})</span>`
        : `<span class="badge live">🟢 Dữ liệu mới (${timeStr})</span>`;

    const modeBadgeHtml = isReadOnly
        ? `<span class="badge pk">👁️ Custom Query (Chỉ xem)</span>`
        : (primaryKeys.length > 0
            ? `<span class="badge pk">🔑 Key: ${escapeHtml(primaryKeys.join(', '))}</span>`
            : `<span class="badge nopk">⚠️ Không có Key (Update theo tất cả cột)</span>`);

    const columns = rows.length > 0 ? Object.keys(rows[0]) : schemas.map(s => s.columnName);
    const pkSet = new Set(primaryKeys.map(k => k.toLowerCase()));

    const schemaMap: Record<string, ColumnSchema> = {};
    for (const s of schemas) {
        schemaMap[s.columnName.toLowerCase()] = s;
    }

    const headerHtml = buildTableHeader(columns, pkSet, schemaMap, isReadOnly);
    const rowsHtml = buildTableRows(rows, columns, pkSet, schemaMap, isReadOnly);

    // Ẩn nút Thêm dòng, Lưu và Làm mới bảng gốc nếu đang ở chế độ Custom Query
    const crudButtonsHtml = isReadOnly
        ? ''
        : `<button class="btn-create" onclick="createNewRow()">➕ Thêm dòng</button>
           <button id="saveBtn" class="btn-save" onclick="saveAllChanges()">💾 Lưu thay đổi (<span id="changeCount">0</span>)</button>
           <button onclick="refreshData()">🔄 Làm mới</button>`;

    const hintHtml = isReadOnly
        ? `<div class="hint">💡 Nhập câu lệnh SQL vào khung trên và nhấn <b>Ctrl + Enter</b> (hoặc bấm <b>▶ Chạy SQL</b>) để xem kết quả.</div>`
        : `<div class="hint">💡 <b>Double-click</b> vào ô để sửa (hiện nút gán nhanh <b>NULL</b> &amp; <b>GETDATE()</b>). Bấm <b>📋</b> để nhân bản dòng, <b>🗑️</b> để đánh dấu xóa.</div>`;

    const tableBodyContent = columns.length > 0
        ? `<table id="dataTable">
             <thead><tr>${headerHtml}</tr></thead>
             <tbody id="tableBody">${rowsHtml}</tbody>
           </table>`
        : `<div style="padding: 24px; text-align: center; color: var(--vscode-descriptionForeground);">
             Chưa có dữ liệu hiển thị. Hãy nhập câu lệnh SQL ở trên và nhấn <b>Ctrl + Enter</b> để thực thi.
           </div>`;

    return `<!DOCTYPE html>
    <html lang="vi">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <style>${getGridStyles()}</style>
    </head>
    <body>
        <div id="toastContainer" class="toast-container"></div>
        <div class="toolbar">
            <div class="left-group">
                <span class="title">${escapeHtml(title)} (${rows.length} dòng)</span>
                ${badgeHtml}
                ${modeBadgeHtml}
            </div>
            <div class="right-group">
                ${crudButtonsHtml}
                <input type="text" id="searchInput" class="search-box" placeholder="Lọc nhanh dữ liệu..." onkeyup="filterTable()" />
            </div>
            <div class="right-group">
                ${crudButtonsHtml}
                <button onclick="exportData('csv')" title="Xuất dữ liệu hiện tại ra tệp CSV">📥 CSV</button>
                <button onclick="exportData('json')" title="Xuất dữ liệu hiện tại ra tệp JSON">📥 JSON</button>
                <input type="text" id="searchInput" class="search-box" placeholder="Lọc nhanh dữ liệu..." onkeyup="filterTable()" />
            </div>
        </div>

        <div class="sql-editor-box">
            <div class="sql-editor-header">
                <span>📝 <b>SQL Command</b> (Nhấn <b>Ctrl + Enter</b> để thực thi, <b>Ctrl + Space</b> để gợi ý)</span>
                <button class="btn-create" style="padding: 3px 10px;" onclick="runSqlCommand()">▶ Chạy SQL</button>
            </div>
            <div class="sql-highlight-wrapper">
                <div id="sqlBackdrop" class="sql-backdrop" aria-hidden="true"></div>
                <textarea id="sqlCommandInput" class="sql-textarea" spellcheck="false"
                    oninput="syncSqlHighlight()" onscroll="syncSqlScroll()"
                    placeholder="Nhập câu lệnh SQL (VD: SELECT TOP 100 * FROM dbo.Users WHERE Status = 1)..."
                >${escapeHtml(currentQuery)}</textarea>
            </div>
            <!-- BẮT BUỘC PHẢI CÓ THẺ NÀY ĐỂ HIỂN THỊ GỢI Ý -->
            <div id="sqlAutocompleteBox" class="autocomplete-list"></div>
        </div>

        ${hintHtml}

        <!-- Thanh sinh câu lệnh SQL cho nhóm dòng đã chọn -->
        <div class="sql-gen-bar">
            <span>🧾 <b>Sinh SQL (<span id="selectedRowCount">0</span> dòng đang chọn):</b></span>
            <button onclick="generateBatchSql('SELECT')">SELECT</button>
            <button onclick="generateBatchSql('INSERT')">INSERT</button>
            <button onclick="generateBatchSql('UPDATE')">UPDATE</button>
            <button onclick="generateBatchSql('DELETE')">DELETE</button>
            <span style="opacity: 0.7; font-size: 11px;">(Tự động đưa lên ô SQL Editor &amp; Copy vào Clipboard)</span>
        </div>
        <div class="table-container">
            ${tableBodyContent}
        </div>
        <script>${getGridScript(rows, columns, schemaMap, pkSet, tableNames, tableName)}</script>
    </body>
    </html>`;
}