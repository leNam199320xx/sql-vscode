function applyRefreshedResultSet(message) {
    const index = Number(message.resultSetIndex);
    const result = message.result;

    if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= resultSetStates.length ||
        !result
    ) {
        console.error(
            '[Result Refresh] Invalid Result Set message.',
            message
        );
        return;
    }

    const state = resultSetStates[index];

    // 1. Chỉ cập nhật dữ liệu của Result được Save.
    state.originalRows = Array.isArray(result.rows)
        ? result.rows
        : [];

    state.columns = Array.isArray(result.columns)
        ? result.columns
        : [];

    state.sourceTable = result.sourceTable || null;

    state.currentTableName =
        result.sourceTable ||
        state.currentTableName;

    state.pkList = result.primaryKeys || [];

    state.schemaMap = {};

    for (const schema of result.schema || []) {
        state.schemaMap[schema.columnName.toLowerCase()] = schema;
    }

    state.canEdit = result.canEdit === true;

    state.readOnlyReason = result.readOnlyReason || '';

    // 2. Chỉ xóa trạng thái CRUD của Result vừa Save.
    state.pendingEdits = {};
    state.deletedRowSet = new Set();
    state.newRows = [];

    // 3. Nếu đang chọn Result này, cập nhật các biến hoạt động.
    if (activeResultSetIndex === index) {
        setActiveGridResultSet(index);
    }

    // 4. Render lại duy nhất một Grid.
    renderSingleResultGrid(index);
}

/**
 * Xử lý trường hợp SQL đã Save nhưng refresh thất bại.
 *
 * Giữ nguyên dữ liệu đang hiển thị nhưng không gửi lại
 * các thao tác có thể đã được commit.
 */
function clearCommittedResultSetChanges(index) {
    if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= resultSetStates.length
    ) {
        return;
    }

    const state = resultSetStates[index];

    state.pendingEdits = {};
    state.deletedRowSet = new Set();
    state.newRows = [];

    if (activeResultSetIndex === index) {
        setActiveGridResultSet(index);
    }

    const panel = document.getElementById(
        `result-panel-${index}`
    );

    if (panel) {
        const saveBtn = panel.querySelector('.result-save-btn');

        if (saveBtn) {
            saveBtn.disabled = false;
        }
    }
}
