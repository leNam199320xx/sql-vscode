import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import {
    ColumnSchema,
    PaginatedQueryResult,
    QueryResultSet
} from './sqlService';
import {
    DisplayLabelDocument,
    ResolvedDisplayLabels,
    resolveDisplayLabels
} from './database/displayLabels';

function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function escapeTextarea(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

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

/**
 * Chuyển giá trị SQL thành nội dung hiển thị trong Grid.
 */
function formatResultCell(
    value: any,
    columnName?: string,
    displayLabels?: ResolvedDisplayLabels
): string {
    let rawValue: string;

    if (value === null || value === undefined) {
        return 'NULL';
    }

    if (value instanceof Date) {
        rawValue = value.toISOString();
    } else if (typeof value === 'object') {
        rawValue = JSON.stringify(value) ?? String(value);
    } else {
        rawValue = String(value);
    }

    const column = columnName
        ? displayLabels?.columns[columnName.toLowerCase()]
        : undefined;
    const configuredOption = column?.options?.find(
        option => String(option.value) === rawValue
    );
    if (configuredOption) {
        return `${configuredOption.label} (${rawValue})`;
    }

    const virtualValue =
        column?.resolvedValues?.[rawValue];
    const mappedValue =
        virtualValue !== undefined
            ? virtualValue
            : (column?.values?.[rawValue] ?? displayLabels?.globalValues?.[rawValue]);

    return mappedValue !== undefined
        ? (mappedValue === rawValue
            ? rawValue
            : `${mappedValue} (${rawValue})`)
        : rawValue;
}

function formatResultCellHtml(
    value: any,
    columnName: string,
    displayLabels?: ResolvedDisplayLabels
): string {
    const text = formatResultCell(value, columnName, displayLabels);
    const rawValue =
        value === null || value === undefined
            ? 'NULL'
            : formatResultCell(value);
    const column = displayLabels?.columns[columnName.toLowerCase()];
    const join = column?.virtualJoin;

    if (
        !join ||
        value === null ||
        value === undefined ||
        !Object.prototype.hasOwnProperty.call(
            column.resolvedValues ?? {},
            rawValue
        )
    ) {
        return escapeHtml(text);
    }

    return `<button
        type="button"
        class="virtual-join-link"
        data-table="${escapeHtml(join.table)}"
        data-database="${escapeHtml(join.database ?? '')}"
        data-column="${escapeHtml(join.column ?? 'Id')}"
        data-value="${escapeHtml(rawValue)}"
        onclick="openVirtualJoin(this)"
        title="Mở ${escapeHtml(join.table)} theo giá trị này"
    >${escapeHtml(text)}</button>`;
}

function formatColumnName(
    columnName: string,
    displayLabels?: ResolvedDisplayLabels
): string {
    const label = displayLabels?.columns[columnName.toLowerCase()]?.label;
    return label && label !== columnName
        ? `${label} (${columnName})`
        : columnName;
}

/**
 * Tạo nhiều Result Tabs.
 *
 * Mỗi Result Set sở hữu một Grid riêng.
 * Chuyển tab chỉ ẩn/hiện panel, không tạo lại Grid.
 */

function buildMultiResultTabsHtml(
    resultSets: QueryResultSet[],
    displayLabels?: DisplayLabelDocument
): string {
    const tabsHtml = resultSets.map((result, index) => {
        const activeClass = index === 0 ? 'active' : '';
        const editable = result.canEdit &&
            result.sourceTable &&
            result.primaryKeys.length > 0;

        const statusHtml = editable
            ? '<span class="result-tab-status editable">CRUD Ready</span>'
            : '<span class="result-tab-status readonly">Read-only</span>';

        return `
            <button
                type="button"
                class="result-tab ${activeClass}"
                id="result-tab-${index}"
                role="tab"
                aria-selected="${index === 0}"
                aria-controls="result-panel-${index}"
                onclick="activateResultTab(${index})"
            >
                <span>${escapeHtml(result.name || `Result ${index + 1}`)}</span>
                <span class="result-tab-count">
                    ${result.rowCount.toLocaleString('vi-VN')}
                </span>
                ${statusHtml}
            </button>
        `;
    }).join('');

    const panelsHtml = resultSets.map((result, index) => {
        const activeClass = index === 0 ? 'active' : '';
        const columns = result.columns || [];
        const rows = result.rows || [];

        const editable = result.canEdit &&
            !!result.sourceTable &&
            result.primaryKeys.length > 0;

        const pkSet = new Set(
            result.primaryKeys.map(key => key.toLowerCase())
        );

        const schemaMap: Record<string, ColumnSchema> = {};
        const resolvedLabels = resolveDisplayLabels(
            displayLabels,
            result.sourceTable || ''
        );

        for (const schema of result.schema || []) {
            schemaMap[schema.columnName.toLowerCase()] = schema;
        }

        // CRUD toolbar riêng cho Result đủ điều kiện.
        const crudToolbar = editable
            ? `
                <div class="result-crud-bar">
                    <span class="result-source-label">
                        ${escapeHtml(result.sourceTable!)}
                    </span>

                    <button
                        class="btn-create"
                        onclick="createNewRow()"
                    >
                        ➕ Thêm dòng
                    </button>

                    <button
                        id="saveBtn-${index}"
                        class="btn-save result-save-btn"
                        onclick="saveAllChanges()"
                        style="display:none"
                    >
                        💾 Lưu thay đổi
                        (<span class="result-change-count">0</span>)
                    </button>
                </div>
            `
            : `
                <div class="result-readonly-info">
                    ${escapeHtml(
                result.readOnlyReason || 'Result chỉ hỗ trợ xem dữ liệu.'
            )}
                </div>
            `;

        const actionHeader = editable
            ? '<th class="action-col">Thao tác</th>'
            : '';

        const headerCells = columns.map(col => {
            const lower = col.toLowerCase();
            const isPk = pkSet.has(lower);
            const isIdentity = schemaMap[lower]?.isIdentity;
            const dtype = schemaMap[lower]?.dataType || '';

            return `
                <th title="${escapeHtml(dtype)}" data-col="${escapeHtml(col)}">
                    ${isPk ? '🔑 ' : ''}
                    ${escapeHtml(formatColumnName(col, resolvedLabels))}
                    ${isIdentity ? ' (ID)' : ''}
                </th>
            `;
        }).join('');

        const rowsHtml = rows.map((row, rowIndex) => {
            const actionCell = editable
                ? `
                    <td class="action-col">
                        <button
                            class="icon-btn"
                            title="Nhân bản dòng"
                            onclick="cloneRow(${rowIndex})"
                        >📋</button>

                        <button
                            class="icon-btn danger"
                            title="Đánh dấu xóa"
                            onclick="toggleDeleteRow(${rowIndex})"
                        >🗑️</button>
                    </td>
                `
                : '';

            const cells = columns.map(col => {
                const lower = col.toLowerCase();

                const isPk = pkSet.has(lower);
                const isIdentity = schemaMap[lower]?.isIdentity || false;
                const dtype = schemaMap[lower]?.dataType || '';

                const value = row[col];

                const isNull =
                    value === null || value === undefined;

                const locked =
                    !editable || isPk || isIdentity;

                const classes = [
                    isNull ? 'null-val' : '',
                    editable && isPk ? 'pk-cell' : '',
                    editable && isIdentity ? 'pk-cell' : '',
                    !locked ? 'editable-cell' : ''
                ].filter(Boolean).join(' ');

                return `
                    <td
                        class="${classes}"
                        data-row="${rowIndex}"
                        data-col="${escapeHtml(col)}"
                        data-dtype="${escapeHtml(dtype)}"
                        data-locked="${locked}"
                    >${formatResultCellHtml(
                        value,
                        col,
                        resolvedLabels
                    )}</td>
                `;
            }).join('');

            return `
                <tr data-row-index="${rowIndex}">
                    ${actionCell}
                    ${cells}
                </tr>
            `;
        }).join('');

        const tableHtml = columns.length > 0
            ? `
                <table class="result-data-table">
                    <thead>
                        <tr>
                            ${actionHeader}
                            ${headerCells}
                        </tr>
                    </thead>

                    <tbody
                        id="result-grid-body-${index}"
                        class="result-grid-body"
                    >
                        ${rowsHtml}
                    </tbody>
                </table>
            `
            : `
                <div class="result-empty">
                    Result Set không có cột dữ liệu.
                </div>
            `;

        return `
            <section
                class="result-grid-panel ${activeClass}"
                id="result-panel-${index}"
                data-result-index="${index}"
                data-filter=""
                role="tabpanel"
                aria-labelledby="result-tab-${index}"
            >
                ${crudToolbar}

                <div class="result-grid-info">
                    <span>${columns.length} cột</span>
                    <span>${rows.length.toLocaleString('vi-VN')} dòng</span>
                </div>

                <div class="result-grid-scroll">
                    ${tableHtml}
                </div>
            </section>
        `;
    }).join('');

    return `
        <div class="result-viewer">
            <div class="result-tabs" role="tablist">
                ${tabsHtml}
            </div>

            <div class="result-panels">
                ${panelsHtml}
            </div>
        </div>
    `;
}

function buildTableHtml(
    rows: any[],
    columns: string[],
    pkSet: Set<string>,
    schemaMap: Record<string, ColumnSchema>,
    isReadOnly: boolean,
    displayLabels?: ResolvedDisplayLabels
): string {
    const chkHeader = `<th class="chk-col"><input type="checkbox" id="selectAllChk" title="Chọn/Bỏ chọn tất cả" onchange="toggleSelectAllRows(this)" /></th>`;
    const actionHeader = isReadOnly ? '' : `<th class="action-col">Thao tác</th>`;
    const headerCells = columns.map(col => {
        const lower = col.toLowerCase();
        const isPk = pkSet.has(lower);
        const isId = schemaMap[lower]?.isIdentity;
        const dtype = schemaMap[lower]?.dataType || '';
        return `<th title="${escapeHtml(dtype)}" data-col="${escapeHtml(col)}">${isPk ? '🔑 ' : ''}${escapeHtml(formatColumnName(col, displayLabels))}${isId ? ' (ID)' : ''}</th>`;
    });

    const rowsHtml = rows.map((row, rowIndex) => {
        const chkCell = `<td class="chk-col"><input type="checkbox" class="row-chk" data-row-index="${rowIndex}" onchange="onRowCheckboxChange(${rowIndex}, this)" /></td>`;
        const actionCell = isReadOnly ? '' : `<td class="action-col">
            <button class="icon-btn" title="Nhân bản dòng (Clone)" onclick="cloneRow(${rowIndex})">📋</button>
            <button class="icon-btn" title="Chọn sinh SQL cho dòng này" onclick="generateSqlForSingleRow(${rowIndex})">🧾</button>
            <button class="icon-btn danger" title="Xóa dòng (Delete)" onclick="toggleDeleteRow(${rowIndex})">🗑️</button>
        </td>`;

        const cells = columns.map(col => {
            const lower = col.toLowerCase();
            const isPk = pkSet.has(lower);
            const isId = schemaMap[lower]?.isIdentity || false;
            const dtype = schemaMap[lower]?.dataType || '';
            const val = row[col];

            const displayVal = formatResultCellHtml(
                val,
                col,
                displayLabels
            );

            const isComputed =
                schemaMap[lower]?.isComputed || false;

            const isRowVersion =
                schemaMap[lower]?.isRowVersion || false;

            const isLocked =
                isReadOnly ||
                isPk ||
                isId ||
                isComputed ||
                isRowVersion;
                
            const classes = [
                (val === null || val === undefined) ? 'null-val' : '',
                isLocked ? (isReadOnly ? '' : 'pk-cell') : 'editable-cell'
            ].filter(Boolean).join(' ');

            return `<td class="${classes}" data-row="${rowIndex}" data-col="${escapeHtml(col)}" data-dtype="${escapeHtml(dtype)}" data-locked="${isLocked}">${displayVal}</td>`;
        }).join('');

        return `<tr data-row-index="${rowIndex}">${chkCell}${actionCell}${cells}</tr>`;
    }).join('');

    return `<table id="dataTable"><thead><tr>${chkHeader}${actionHeader}${headerCells.join('')}</tr></thead><tbody id="tableBody" data-grid-layout="table">${rowsHtml}</tbody></table>`;
}
