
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
                canEdit: initialState.isReadOnly !== true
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
