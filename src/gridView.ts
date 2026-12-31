import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { escapeHtml, escapeTextarea } from './grid/htmlEscaping';
import { buildMultiResultTabsHtml, buildTableHtml } from './grid/resultHtmlBuilder';
import {
    ColumnSchema,
    PaginatedQueryResult,
    QueryResultSet
} from './sqlService';
import {
    DisplayLabelDocument,
    resolveDisplayLabels
} from './database/displayLabels';

export function getWebviewContent(
    webview: vscode.Webview,
    extensionUri: vscode.Uri,
    title: string,
    rows: any[],
    fromCache: boolean,
    timestamp: number,
    primaryKeys: string[] = [],
    schemas: ColumnSchema[] = [],
    currentQuery: string = '',
    isReadOnly: boolean = false,
    tableNames: string[] = [],
    tableName: string = '',
    pagination?: PaginatedQueryResult,
    resultSets?: QueryResultSet[],
    fullExportMode: 'table' | 'query' = 'table',
    displayLabels?: DisplayLabelDocument
): string {
    // Đọc khung giao diện từ thư mục wwwroot/index.html
    const htmlFilePath = path.join(extensionUri.fsPath, 'wwwroot', 'index.html');
    let html = fs.readFileSync(htmlFilePath, 'utf8');

    // Hàm tiện ích tạo URI an toàn cho từng tệp trong wwwroot
    const getWebviewUri = (...segments: string[]) =>
        webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'wwwroot', ...segments)).toString();

    const resultList = Array.isArray(resultSets)
        ? resultSets
        : [];

    const firstResultColumns = resultList[0]?.columns || [];

    const columns = firstResultColumns.length > 0
        ? firstResultColumns
        : (rows.length > 0
            ? Object.keys(rows[0])
            : schemas.map(s => s.columnName));

    const isMultiResult = resultList.length > 1;
    const currentDisplayLabels = resolveDisplayLabels(
        displayLabels,
        tableName
    );

    const pkSet = new Set(primaryKeys.map(k => k.toLowerCase()));
    const schemaMap: Record<string, ColumnSchema> = {};
    for (const s of schemas) {
        schemaMap[s.columnName.toLowerCase()] = s;
    }

    const tableBodyContent = isMultiResult
        ? buildMultiResultTabsHtml(resultList, displayLabels)
        : (columns.length > 0
            ? buildTableHtml(
                rows,
                columns,
                pkSet,
                schemaMap,
                isReadOnly,
                currentDisplayLabels
            )
            : `<div style="padding: 24px; text-align: center; color: var(--vscode-descriptionForeground);">
             Chưa có dữ liệu hiển thị. Hãy nhập câu lệnh SQL ở trên và nhấn <b>Ctrl + Enter</b> để thực thi.
           </div>`);

    const timeStr = new Date(timestamp).toLocaleTimeString('vi-VN');
    const badgeHtml = fromCache
        ? `<span class="badge cache">⚡ Từ Cache (${timeStr})</span>`
        : `<span class="badge live">🟢 Dữ liệu mới (${timeStr})</span>`;

    const modeBadgeHtml = isReadOnly
        ? `<span class="badge pk">👁️ Custom Query (Chỉ xem)</span>`
        : (primaryKeys.length > 0
            ? `<span class="badge pk">🔑 Key: ${escapeHtml(primaryKeys.join(', '))}</span>`
            : `<span class="badge nopk">⚠️ Không có Key (Update theo tất cả cột)</span>`);

    const crudButtonsHtml = isReadOnly
        ? ''
        : `<button class="btn-create" onclick="createNewRow()">➕ Thêm dòng</button>
           <button id="saveBtn" class="btn-save" onclick="saveAllChanges()">💾 Lưu thay đổi (<span id="changeCount">0</span>)</button>
           <button onclick="refreshData()">🔄 Làm mới</button>`;

    const hintHtml = isReadOnly
        ? `<div class="hint">💡 Nhập câu lệnh SQL vào khung trên và nhấn <b>Ctrl + Enter</b> để xem kết quả.</div>`
        : `<div class="hint">💡 <b>Double-click</b> vào ô để sửa (hiện nút <b>NULL</b> &amp; <b>GETDATE()</b>). Bấm <b>📋</b> để nhân bản, <b>🗑️</b> để đánh dấu xóa.</div>`;

    const initialState = {
        originalRows: rows,
        columns,
        schemaMap,
        pkList: Array.from(pkSet),
        availableTables: tableNames,
        currentTableName: tableName || 'dbo.TenBang',
        displayLabels: currentDisplayLabels,

        // Trạng thái quyền chỉnh sửa của Grid hiện tại.
        isReadOnly,

        resultSets: resultList.map((result, index) => {
            const resultSchemaMap: Record<string, ColumnSchema> = {};

            for (const schema of result.schema || []) {
                resultSchemaMap[schema.columnName.toLowerCase()] = schema;
            }

            return {
                index: result.index,
                name: result.name,
                rows: result.rows,
                columns: result.columns,
                rowCount: result.rowCount,
                schema: result.schema || [],
                schemaMap: resultSchemaMap,
                pkList: result.primaryKeys || [],
                currentTableName: result.sourceTable || tableName,
                sourceTable: result.sourceTable,
                canEdit: result.canEdit === true,
                readOnlyReason: result.readOnlyReason,
                displayLabels: resolveDisplayLabels(
                    displayLabels,
                    result.sourceTable || tableName
                )
            };
        }),

        pagination: pagination || {
            isPaginated: false,
            page: 1,
            pageSize: 100,
            totalRows: rows.length
        }
    };
    const fullExportButtonsHtml = fullExportMode === 'query'
        ? `
        <button
            onclick="exportFullQuery('csv')"
            title="Xuất toàn bộ kết quả Result đang chọn ra CSV">
            📦 Full Result CSV
        </button>

        <button
            onclick="exportFullQuery('json')"
            title="Xuất toàn bộ kết quả Result đang chọn ra JSON">
            📦 Full Result JSON
        </button>
      `
        : `
        <button
            onclick="exportFullTable('csv')"
            title="Xuất toàn bộ bảng SQL Server ra CSV">
            📦 Full Table CSV
        </button>

        <button
            onclick="exportFullTable('json')"
            title="Xuất toàn bộ bảng SQL Server ra JSON">
            📦 Full Table JSON
        </button>
      `;
    const followButtonsHtml = fullExportMode === 'table' && tableName
        ? `
        <button
            onclick="followCurrentTable()"
            title="Theo dõi bảng này. Có dữ liệu mới sẽ có thông báo.">
            🔔 Theo dõi
        </button>

        <button
            onclick="unfollowCurrentTable()"
            title="Bỏ theo dõi bảng này">
            🔕 Bỏ theo dõi
        </button>
      `
        : '';
    const sqlGenBarHtml = isMultiResult
        ? ''
        : `
        <div class="sql-gen-bar">
            <span>🧾 <b>Sinh SQL (<span id="selectedRowCount">0</span> dòng đang chọn):</b></span>
            <button onclick="generateBatchSql('SELECT')">SELECT</button>
            <button onclick="generateBatchSql('INSERT')">INSERT</button>
            <button onclick="generateBatchSql('UPDATE')">UPDATE</button>
            <button onclick="generateBatchSql('DELETE')">DELETE</button>
            <button onclick="generateCreateTableSql()" title="Sinh lệnh CREATE TABLE của bảng hiện tại">CREATE TABLE</button>
            <span style="opacity: 0.7; font-size: 11px;">
                (Tự động đưa lên ô SQL Editor &amp; Copy vào Clipboard)
            </span>
        </div>
    `;
    // Ánh xạ toàn bộ đường dẫn CSS, JS và dữ liệu vào index.html
    const replacements: Record<string, string> = {
        '{{cspSource}}': webview.cspSource,
        '{{cssUri}}': getWebviewUri('grid.css'),
                '{{gridStateJsUri}}': getWebviewUri('js', 'core', 'gridState.js'),
        '{{cellValueHelpersJsUri}}': getWebviewUri('js', 'core', 'cellValueHelpers.js'),
        '{{columnLabelEditorJsUri}}': getWebviewUri('js', 'core', 'columnLabelEditor.js'),
        '{{valueLabelContextMenuJsUri}}': getWebviewUri('js', 'core', 'valueLabelContextMenu.js'),
        '{{rowSnapshotJsUri}}': getWebviewUri('js', 'core', 'rowSnapshot.js'),
        '{{rowActionsJsUri}}': getWebviewUri('js', 'rowActions.js'),
        '{{cellEditorJsUri}}': getWebviewUri('js', 'cellEditor.js'),
        '{{exportManagerJsUri}}': getWebviewUri('js', 'exportManager.js'),
        '{{toolbarNotificationsJsUri}}': getWebviewUri('js', 'toolbar', 'notifications.js'),
        '{{toolbarSaveActionsJsUri}}': getWebviewUri('js', 'toolbar', 'saveActions.js'),
        '{{toolbarResultGridRendererJsUri}}': getWebviewUri('js', 'toolbar', 'resultGridRenderer.js'),
        '{{toolbarResultSetManagerJsUri}}': getWebviewUri('js', 'toolbar', 'resultSetManager.js'),
        '{{toolbarMessageHandlersJsUri}}': getWebviewUri('js', 'toolbar', 'messageHandlers.js'),
        '{{toolbarNavigationJsUri}}': getWebviewUri('js', 'toolbar', 'navigation.js'),
        '{{toolbarFilterActionsJsUri}}': getWebviewUri('js', 'toolbar', 'filterActions.js'),
        '{{toolbarExportActionsJsUri}}': getWebviewUri('js', 'toolbar', 'exportActions.js'),
        '{{sqlEditorJsUri}}': getWebviewUri('js', 'sqlEditor.js'),
        '{{sqlGeneratorJsUri}}': getWebviewUri('js', 'sqlGenerator.js'),
        '{{sqlLexerJsUri}}': getWebviewUri(
            'js', 'sqlEditor', 'sqlLexer.js'
        ),
        '{{sqlTableResolverJsUri}}': getWebviewUri(
            'js', 'sqlTableResolver.js'
        ),
        '{{sqlHighlighterJsUri}}': getWebviewUri(
            'js', 'sqlEditor', 'sqlHighlighter.js'
        ),
        '{{sqlAutocompleteJsUri}}': getWebviewUri(
            'js', 'sqlEditor', 'sqlAutocomplete.js'
        ),
        '{{sqlEditorActionsJsUri}}': getWebviewUri(
            'js', 'sqlEditor', 'sqlEditorActions.js'
        ),
        '{{sqlEditorUIJsUri}}': getWebviewUri(
            'js', 'sqlEditor', 'sqlEditorUI.js'
        ),
        '{{sqlEditorEntryJsUri}}': getWebviewUri(
            'js', 'sqlEditor', 'sqlEditor.js'
        ),
        '{{sqlPaginationJsUri}}': getWebviewUri(
            'js', 'sqlEditor', 'sqlPagination.js'
        ),
        '{{sqlFormatterLibJsUri}}': getWebviewUri(
            'js', 'vendor', 'sql-formatter.min.js'
        ),
        '{{sqlFormatterJsUri}}': getWebviewUri(
            'js', 'sqlEditor', 'sqlFormatter.js'
        ),
        '{{title}}': escapeHtml(title),
        '{{rowCount}}': String(rows.length),
        '{{badgeHtml}}': badgeHtml,
        '{{modeBadgeHtml}}': modeBadgeHtml,
        '{{crudButtonsHtml}}': crudButtonsHtml,
        '{{fullExportButtonsHtml}}': fullExportButtonsHtml,
        '{{followButtonsHtml}}': followButtonsHtml,
        '{{scheduleButtonHtml}}': fullExportMode === 'table' ? `<button class="sql-action-btn sql-action-utility" onclick="addCurrentSqlToSchedule()" title="Tạo Schedule từ SQL hiện tại">🗓 <span>Add to Schedule</span></button>` : '',
        '{{sqlGenBarHtml}}': sqlGenBarHtml,
        '{{hintHtml}}': hintHtml,
        '{{currentQuery}}': escapeTextarea(currentQuery),
        '{{tableBodyContent}}': tableBodyContent,
        '{{initialStateJson}}': JSON.stringify(initialState).replace(/</g, '\\u003c')
    };

    for (const [key, value] of Object.entries(replacements)) {
        html = html.split(key).join(value);
    }

    return html;
}

