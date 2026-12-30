
const vscode = acquireVsCodeApi();

// Đọc và parse dữ liệu khởi tạo từ thẻ:
// <script id="initial-state" type="application/json">
let initialState = {};

try {
    const stateEl = document.getElementById('initial-state');

    if (stateEl && stateEl.textContent) {
        const parsedState = JSON.parse(stateEl.textContent);

        if (
            parsedState &&
            typeof parsedState === 'object' &&
            !Array.isArray(parsedState)
        ) {
            initialState = parsedState;
        }
    }
} catch (err) {
    console.error('Lỗi parse dữ liệu khởi tạo:', err);
}

/**
 * Tạo state độc lập cho từng Result Set.
 */
function createGridResultState(result = {}) {
    const rows = Array.isArray(result.rows)
        ? result.rows
        : [];

    const resultColumns = Array.isArray(result.columns)
        ? result.columns
        : [];

    const resultPkList = Array.isArray(result.pkList)
        ? result.pkList
        : [];

    const resultAvailableTables = Array.isArray(result.availableTables)
        ? result.availableTables
        : (
            Array.isArray(initialState.availableTables)
                ? initialState.availableTables
                : []
        );

    const currentTable =
        result.sourceTable ||
        result.currentTableName ||
        initialState.currentTableName ||
        'dbo.TenBang';

    const sourceTable =
        result.sourceTable ||
        (
            initialState.isReadOnly !== true
                ? result.currentTableName ||
                initialState.currentTableName ||
                null
                : null
        );

    return {
        originalRows: rows,
        columns: resultColumns,
        displayLabels:
            result.displayLabels &&
            typeof result.displayLabels === 'object'
                ? result.displayLabels
                : { columns: {}, globalValues: {} },

        schemaMap:
            result.schemaMap &&
            typeof result.schemaMap === 'object'
                ? result.schemaMap
                : {},

        pkList: resultPkList,

        availableTables: resultAvailableTables,

        currentTableName: currentTable,

        sourceTable,

        canEdit: result.canEdit !== undefined
            ? result.canEdit === true
            : initialState.isReadOnly !== true,

        readOnlyReason:
            typeof result.readOnlyReason === 'string'
                ? result.readOnlyReason
                : '',

        pendingEdits: {},
        deletedRowSet: new Set(),
        newRows: []
    };
}

// Khởi tạo state cho tất cả Result Sets.
const resultSetStates =
    Array.isArray(initialState.resultSets) &&
    initialState.resultSets.length > 0
        ? initialState.resultSets.map(createGridResultState)
        : [
            createGridResultState({
                rows: initialState.originalRows || [],
                columns: initialState.columns || [],
                schemaMap: initialState.schemaMap || {},
                pkList: initialState.pkList || [],
                currentTableName: initialState.currentTableName,
                sourceTable: initialState.sourceTable,
                canEdit: initialState.isReadOnly !== true,
                displayLabels: initialState.displayLabels
            })
        ];

// Result Set đang hoạt động.
let activeResultSetIndex = 0;
let activeGridState = resultSetStates[0];

// Các biến tương thích với những module hiện tại.
// Những biến này luôn tham chiếu đến activeGridState.
let originalRows = activeGridState.originalRows;
let columns = activeGridState.columns;
let schemaMap = activeGridState.schemaMap;

let pkList = activeGridState.pkList;
let pkSet = new Set(pkList);

let availableTables = activeGridState.availableTables;
let currentTableName = activeGridState.currentTableName;

let pendingEdits = activeGridState.pendingEdits;
let deletedRowSet = activeGridState.deletedRowSet;
let newRows = activeGridState.newRows;

let canEdit = activeGridState.canEdit;
let sourceTable = activeGridState.sourceTable;
let readOnlyReason = activeGridState.readOnlyReason;
let displayLabels = activeGridState.displayLabels;

/**
 * Chuyển trạng thái làm việc sang Result Set khác.
 *
 * Tất cả biến tương thích phải được cập nhật cùng lúc,
 * tránh sử dụng nhầm dữ liệu hoặc quyền chỉnh sửa của tab trước.
 *
 * @param {number} index
 * @returns {boolean}
 */
function setActiveGridResultSet(index) {
    if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= resultSetStates.length
    ) {
        return false;
    }

    activeResultSetIndex = index;
    activeGridState = resultSetStates[index];

    originalRows = activeGridState.originalRows;
    columns = activeGridState.columns;
    schemaMap = activeGridState.schemaMap;

    pkList = activeGridState.pkList;
    pkSet = new Set(pkList);

    availableTables = activeGridState.availableTables;
    currentTableName = activeGridState.currentTableName;

    pendingEdits = activeGridState.pendingEdits;
    deletedRowSet = activeGridState.deletedRowSet;
    newRows = activeGridState.newRows;

    canEdit = activeGridState.canEdit;
    sourceTable = activeGridState.sourceTable;
    readOnlyReason = activeGridState.readOnlyReason;
    displayLabels = activeGridState.displayLabels;

    if (typeof updateSaveButton === 'function') {
        updateSaveButton();
    }

    return true;
}

/**
 * Lấy Result Set đang hoạt động.
 *
 * @returns {{index: number, state: Object}}
 */
function getActiveGridResultSet() {
    return {
        index: activeResultSetIndex,
        state: activeGridState
    };
}

/**
 * Cập nhật trạng thái nút Save của Result Set đang hoạt động.
 */
function updateSaveButton() {
    const activePanel = document.querySelector(
        '.result-grid-panel.active'
    );

    const saveBtn = activePanel
        ? activePanel.querySelector('.result-save-btn')
        : document.getElementById('saveBtn');

    const countSpan = activePanel
        ? activePanel.querySelector('.result-change-count')
        : document.getElementById('changeCount');

    if (!saveBtn || !countSpan) return;

    const activeNewRows = newRows.filter(
        row => row !== null && row !== undefined
    ).length;

    const totalChanges =
        Object.keys(pendingEdits).length +
        deletedRowSet.size +
        activeNewRows;

    saveBtn.style.display =
        totalChanges > 0 ? 'inline-block' : 'none';

    countSpan.textContent = totalChanges;
}

/**
 * Escape HTML để tránh đưa dữ liệu trực tiếp vào markup.
 */
function escapeHtmlClient(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function getRawCellText(value) {
    if (value === null || value === undefined) {
        return 'NULL';
    }

    if (value instanceof Date) {
        return value.toISOString();
    }

    if (typeof value === 'object') {
        return JSON.stringify(value) ?? String(value);
    }

    return String(value);
}

function getColumnDisplayName(columnName) {
    const column = displayLabels?.columns?.[columnName.toLowerCase()];
    const label = column?.label;

    return label && label !== columnName
        ? `${label} (${columnName})`
        : columnName;
}

function getCellDisplayText(columnName, value) {
    const rawText = getRawCellText(value);

    if (value === null || value === undefined) {
        return rawText;
    }

    const column =
        displayLabels?.columns?.[columnName.toLowerCase()];
    const configuredOption = column?.options?.find(
        option => String(option.value) === rawText
    );
    if (configuredOption) {
        return `${configuredOption.label} (${rawText})`;
    }

    const virtualLabel = column?.resolvedValues?.[rawText];
    const mappedLabel =
        virtualLabel !== undefined
            ? virtualLabel
            : (column?.values?.[rawText] ?? displayLabels?.globalValues?.[rawText]);

    return mappedLabel !== undefined
        ? (mappedLabel === rawText
            ? rawText
            : `${mappedLabel} (${rawText})`)
        : rawText;
}

function getCellRawValue(cell) {
    if (!cell?.dataset?.col) {
        return undefined;
    }

    if (cell.dataset.newRow !== undefined) {
        const newIndex = Number.parseInt(cell.dataset.newRow, 10);
        return newRows[newIndex]?.[cell.dataset.col];
    }

    const rowIndex = Number.parseInt(
        cell.dataset.row ?? cell.closest('tr')?.dataset?.rowIndex,
        10
    );
    if (!Number.isInteger(rowIndex)) {
        return undefined;
    }

    const edits = pendingEdits[rowIndex];
    return Object.prototype.hasOwnProperty.call(
        edits || {},
        cell.dataset.col
    )
        ? edits[cell.dataset.col]
        : originalRows[rowIndex]?.[cell.dataset.col];
}

function openVirtualJoin(button) {
    const table = button?.dataset?.table;
    const database = button?.dataset?.database || '';
    const column = button?.dataset?.column;
    const value = button?.dataset?.value;

    if (!table || !column || value === undefined) {
        return;
    }

    vscode.postMessage({
        command: 'openVirtualJoin',
        database,
        table,
        column,
        value
    });
}

function setCellDisplayContent(element, columnName, value) {
    const rawValue = getRawCellText(value);
    const column =
        displayLabels?.columns?.[columnName.toLowerCase()];
    const found =
        value !== null &&
        value !== undefined &&
        column?.virtualJoin &&
        Object.prototype.hasOwnProperty.call(
            column.resolvedValues || {},
            rawValue
        );

    if (!found) {
        element.textContent = getCellDisplayText(columnName, value);
        return;
    }

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'virtual-join-link';
    button.dataset.table = column.virtualJoin.table;
    button.dataset.database = column.virtualJoin.database || '';
    button.dataset.column = column.virtualJoin.column || 'Id';
    button.dataset.value = rawValue;
    button.title = `Mở ${column.virtualJoin.table} theo giá trị này`;
    button.textContent = getCellDisplayText(columnName, value);
    button.addEventListener('click', event => {
        event.stopPropagation();
        openVirtualJoin(button);
    });
    element.replaceChildren(button);
}

(function initColumnLabelEditor() {
    const root = document.querySelector('.table-container');
    if (!root) {
        return;
    }

    root.addEventListener('dblclick', event => {
        const header = event.target.closest('th[data-col]');
        if (!header) {
            return;
        }

        event.preventDefault();
        event.stopPropagation();

        const columnName = header.dataset.col;
        if (!columnName) {
            return;
        }

        vscode.postMessage({
            command: 'editColumnLabel',
            column: columnName,
            table: currentTableName
        });
    });
})();

(function initValueLabelMenu() {
    const menu = document.createElement('div');
    menu.className = 'value-label-context-menu';
    menu.setAttribute('aria-hidden', 'true');
    menu.innerHTML = `
        <button type="button" class="column-options-context-action">
            ⚙️ Cấu hình danh sách Key - Value...
        </button>
        <button type="button" class="value-label-context-action">
            🏷️ Gắn nhãn theo cột
        </button>
        <button type="button" class="global-value-label-context-action">
            🌐 Gắn nhãn chung cho giá trị
        </button>
        <button type="button" class="reload-join-context-action">
            🔄 Reload nhãn join ảo
        </button>
        <button type="button" class="configure-join-context-action">
            🔗 Cấu hình join ảo...
        </button>
    `;
    document.body.appendChild(menu);

    let selectedValue = null;

    document.addEventListener('contextmenu', event => {
        const target = event.target instanceof Element
            ? event.target
            : event.target?.parentElement;
        const header = target?.closest('.table-container th[data-col]');
        const cell = target?.closest('.table-container td[data-col]');
        const columnElement = header || cell;
        if (!columnElement) {
            menu.classList.remove('visible');
            menu.setAttribute('aria-hidden', 'true');
            selectedValue = null;
            return;
        }

        event.preventDefault();
        event.stopPropagation();
        const rawValue = cell ? getCellRawValue(cell) : undefined;
        selectedValue = {
            table: currentTableName,
            column: columnElement.dataset.col,
            rawValue,
            fromHeader: Boolean(header)
        };
        const valueAction =
            menu.querySelector('.value-label-context-action');
        const reloadAction =
            menu.querySelector('.reload-join-context-action');
        valueAction.style.display = header ? 'none' : '';
        menu.querySelector('.column-options-context-action').style.display =
            header ? '' : 'none';
        reloadAction.style.display =
            header ||
            !displayLabels?.columns?.[
                columnElement.dataset.col.toLowerCase()
            ]?.virtualJoin
                ? 'none'
                : '';
        const x = Math.min(
            event.clientX,
            Math.max(0, window.innerWidth - 210)
        );
        const y = Math.min(
            event.clientY,
            Math.max(0, window.innerHeight - 50)
        );
        menu.style.left = `${Math.max(0, x)}px`;
        menu.style.top = `${Math.max(0, y)}px`;
        menu.classList.add('visible');
        menu.setAttribute('aria-hidden', 'false');
    });

    menu.querySelector('.column-options-context-action').addEventListener('mousedown', event => {
        event.preventDefault();
        event.stopPropagation();
        const selection = selectedValue;
        selectedValue = null;
        menu.classList.remove('visible');
        menu.setAttribute('aria-hidden', 'true');
        if (!selection?.fromHeader || !selection.column || !selection.table) return;
        vscode.postMessage({
            command: 'editColumnOptions',
            table: selection.table,
            column: selection.column
        });
    });

    menu.querySelector('.value-label-context-action').addEventListener('mousedown', event => {
        event.preventDefault();
        event.stopPropagation();

        const selection = selectedValue;
        selectedValue = null;
        menu.classList.remove('visible');
        menu.setAttribute('aria-hidden', 'true');

        if (
            !selection?.column ||
            selection.rawValue === null ||
            selection.rawValue === undefined
        ) {
            showToast('Chỉ có thể gắn nhãn cho giá trị không NULL.', 'info');
            return;
        }

        vscode.postMessage({
            command: 'editValueLabel',
            table: selection.table,
            column: selection.column,
            value: getRawCellText(selection.rawValue)
        });
    });

    menu.querySelector('.global-value-label-context-action').addEventListener('mousedown', event => {
        event.preventDefault();
        event.stopPropagation();
        const selection = selectedValue;
        selectedValue = null;
        menu.classList.remove('visible');
        menu.setAttribute('aria-hidden', 'true');
        if (selection?.rawValue === null || selection?.rawValue === undefined) {
            showToast('Chỉ có thể gắn nhãn chung cho giá trị không NULL.', 'info');
            return;
        }
        vscode.postMessage({
            command: 'editGlobalValueLabel',
            value: getRawCellText(selection.rawValue)
        });
    });

    menu.querySelector('.reload-join-context-action').addEventListener('mousedown', event => {
        event.preventDefault();
        event.stopPropagation();

        const selection = selectedValue;
        selectedValue = null;
        menu.classList.remove('visible');
        menu.setAttribute('aria-hidden', 'true');

        if (!selection?.column) {
            return;
        }

        const columnConfig =
            displayLabels?.columns?.[selection.column.toLowerCase()];
        if (!columnConfig?.virtualJoin) {
            showToast('Cột này chưa cấu hình virtualJoin.', 'info');
            return;
        }

        const activeRoot =
            document.querySelector('.result-grid-panel.active') ||
            document.querySelector('.table-container');
        const values = [];
        const seen = new Set();
        activeRoot?.querySelectorAll('td[data-col]').forEach(cell => {
            if (cell.dataset.col !== selection.column) {
                return;
            }
            const rawValue = getCellRawValue(cell);
            if (rawValue === null || rawValue === undefined) {
                return;
            }
            const key = getRawCellText(rawValue);
            if (!seen.has(key)) {
                seen.add(key);
                values.push(rawValue);
            }
        });

        vscode.postMessage({
            command: 'reloadVirtualJoin',
            table: selection.table,
            column: selection.column,
            values
        });
    });

    menu.querySelector('.configure-join-context-action').addEventListener('mousedown', event => {
        event.preventDefault();
        event.stopPropagation();

        const selection = selectedValue;
        selectedValue = null;
        menu.classList.remove('visible');
        menu.setAttribute('aria-hidden', 'true');
        if (!selection?.column) {
            return;
        }

        const values = [];
        const seen = new Set();
        const activeRoot =
            document.querySelector('.result-grid-panel.active') ||
            document.querySelector('.table-container');
        activeRoot?.querySelectorAll('td[data-col]').forEach(cell => {
            if (cell.dataset.col !== selection.column) {
                return;
            }
            const rawValue = getCellRawValue(cell);
            if (rawValue === null || rawValue === undefined) {
                return;
            }
            const key = getRawCellText(rawValue);
            if (!seen.has(key)) {
                seen.add(key);
                values.push(rawValue);
            }
        });

        vscode.postMessage({
            command: 'configureVirtualJoin',
            table: selection.table,
            column: selection.column,
            values
        });
    });

    document.addEventListener('mousedown', event => {
        if (menu.contains(event.target)) {
            return;
        }
        menu.classList.remove('visible');
        menu.setAttribute('aria-hidden', 'true');
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            menu.classList.remove('visible');
            menu.setAttribute('aria-hidden', 'true');
        }
    });
})();

/**
 * Lấy snapshot hiện tại của một dòng.
 *
 * Kết hợp:
 * - Original row
 * - Pending edits
 *
 * Không thay đổi dữ liệu nguồn.
 *
 * @param {number} rowIndex
 * @returns {Object|null}
 */
function getCurrentRowSnapshot(rowIndex) {
    if (
        !Number.isInteger(rowIndex) ||
        rowIndex < 0 ||
        rowIndex >= originalRows.length
    ) {
        return null;
    }

    const source = originalRows[rowIndex];

    if (!source || typeof source !== 'object') {
        return null;
    }

    const snapshot = {};

    for (const col of columns) {
        snapshot[col] = source[col];
    }

    const edits = pendingEdits[rowIndex];

    if (edits && typeof edits === 'object') {
        for (const [col, value] of Object.entries(edits)) {
            if (columns.includes(col)) {
                snapshot[col] = value;
            }
        }
    }

    return snapshot;
}
