import { ColumnSchema, QueryResultSet } from '../sqlService';
import { DisplayLabelDocument, ResolvedDisplayLabels, resolveDisplayLabels } from '../database/displayLabels';
import { escapeHtml } from './htmlEscaping';
import { formatResultCellHtml, formatColumnName } from './cellFormatting';

/**
 * Tạo nhiều Result Tabs.
 *
 * Mỗi Result Set sở hữu một Grid riêng.
 * Chuyển tab chỉ ẩn/hiện panel, không tạo lại Grid.
 */

export function buildMultiResultTabsHtml(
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

export function buildTableHtml(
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
