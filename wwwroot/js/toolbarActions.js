function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = 'toast ' + type;
    const icon = type === 'success' ? '✅' : (type === 'error' ? '❌' : 'ℹ️');
    toast.innerHTML = '<span>' + icon + '</span><span>' + escapeHtmlClient(message) + '</span>';

    container.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('show'));

    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 300);
    }, 3500);
}


function saveAllChanges() {
    if (!canEdit || !sourceTable) {
        showToast(
            readOnlyReason || 'Result này không hỗ trợ chỉnh sửa.',
            'error'
        );
        return;
    }

    const activeInput = document.querySelector('.cell-editor');

    if (activeInput) {
        activeInput.blur();
    }

    const editsPayload = Object.keys(pendingEdits).map(rowIdxStr => {
        const idx = parseInt(rowIdxStr, 10);

        return {
            originalRow: originalRows[idx],
            updatedValues: pendingEdits[idx]
        };
    });

    const deletesPayload = Array.from(deletedRowSet).map(
        idx => originalRows[idx]
    );

    const createsPayload = newRows.filter(
        row => row !== null
    );

    if (
        editsPayload.length === 0 &&
        deletesPayload.length === 0 &&
        createsPayload.length === 0
    ) {
        showToast('Không có thay đổi nào để lưu.', 'info');
        return;
    }

    const activePanel = document.querySelector(
        '.result-grid-panel.active'
    );

    const saveBtn = activePanel
        ? activePanel.querySelector('.result-save-btn')
        : document.getElementById('saveBtn');

    if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = '⏳ Đang lưu...';
    }

    vscode.postMessage({
        command: 'saveAll',

        // Xác định chính xác Result Set cần lưu.
        resultSetIndex: activeResultSetIndex,

        // Không lấy tên bảng từ Webview để quyết định SQL.
        creates: createsPayload,
        edits: editsPayload,
        deletes: deletesPayload
    });
}

/**
 * Render lại bảng của một Result Set.
 *
 * Không thay thế các Result Panel khác.
 */
function renderSingleResultGrid(index) {
    const state = resultSetStates[index];

    const panel = document.getElementById(
        `result-panel-${index}`
    );

    if (!state || !panel) return;

    const scrollContainer = panel.querySelector(
        '.result-grid-scroll'
    );

    if (!scrollContainer) return;

    const previousTop = scrollContainer.scrollTop;
    const previousLeft = scrollContainer.scrollLeft;

    // Tạo lại Table DOM.
    const table = document.createElement('table');
    table.className = 'result-data-table';

    const thead = document.createElement('thead');
    const headerRow = document.createElement('tr');

    const primaryKeySet = new Set(
        state.pkList.map(pk => pk.toLowerCase())
    );

    // Cột thao tác chỉ xuất hiện khi được phép CRUD.
    if (state.canEdit) {
        const actionHeader = document.createElement('th');
        actionHeader.className = 'action-col';
        actionHeader.textContent = 'Thao tác';
        headerRow.appendChild(actionHeader);
    }

    for (const col of state.columns) {
        const lower = col.toLowerCase();
        const schema = state.schemaMap[lower];

        const th = document.createElement('th');
        th.dataset.col = col;

        th.textContent =
            `${primaryKeySet.has(lower) ? '🔑 ' : ''}${getColumnDisplayName(col)}`;

        th.title = schema?.dataType || '';

        headerRow.appendChild(th);
    }

    thead.appendChild(headerRow);

    const tbody = document.createElement('tbody');

    tbody.id = `result-grid-body-${index}`;
    tbody.className = 'result-grid-body';

    state.originalRows.forEach((row, rowIndex) => {
        const tr = document.createElement('tr');

        tr.dataset.rowIndex = String(rowIndex);

        // Action buttons.
        if (state.canEdit) {
            const actionCell = document.createElement('td');
            actionCell.className = 'action-col';

            const cloneButton = document.createElement('button');
            cloneButton.type = 'button';
            cloneButton.className = 'icon-btn';
            cloneButton.title = 'Nhân bản dòng';
            cloneButton.textContent = '📋';
            cloneButton.addEventListener('click', () => {
                cloneRow(rowIndex);
            });

            const deleteButton = document.createElement('button');
            deleteButton.type = 'button';
            deleteButton.className = 'icon-btn danger';
            deleteButton.title = 'Đánh dấu xóa';
            deleteButton.textContent = '🗑️';
            deleteButton.addEventListener('click', () => {
                toggleDeleteRow(rowIndex);
            });

            actionCell.append(cloneButton, deleteButton);
            tr.appendChild(actionCell);
        }

        // Data cells.
        for (const col of state.columns) {
            const lower = col.toLowerCase();

            const schema = state.schemaMap[lower];

            const isPrimaryKey = primaryKeySet.has(lower);
            const isIdentity = schema?.isIdentity === true;

            const locked =
                !state.canEdit ||
                isPrimaryKey ||
                isIdentity;

            const value = row[col];

            const td = document.createElement('td');

            td.dataset.row = String(rowIndex);
            td.dataset.col = col;
            td.dataset.dtype = schema?.dataType || '';
            td.dataset.locked = String(locked);

            if (value === null || value === undefined) {
                td.classList.add('null-val');
            }

            if (isPrimaryKey || isIdentity) {
                td.classList.add('pk-cell');
            }

            if (!locked) {
                td.classList.add('editable-cell');
            }

            setCellDisplayContent(td, col, value);

            tr.appendChild(td);
        }

        // Áp dụng lại filter riêng của Result.
        const filter = (panel.dataset.filter || '').toLowerCase();

        if (filter) {
            const text = tr.textContent || '';

            tr.style.display = text.toLowerCase().includes(filter)
                ? ''
                : 'none';
        }

        tbody.appendChild(tr);
    });

    table.append(thead, tbody);

    scrollContainer.replaceChildren(table);

    scrollContainer.scrollTop = previousTop;
    scrollContainer.scrollLeft = previousLeft;

    // Cập nhật thông tin Result.
    const info = panel.querySelector('.result-grid-info');

    if (info) {
        info.textContent =
            `${state.columns.length} cột · ${state.originalRows.length} dòng`;
    }

    // Cập nhật số dòng trên tab.
    const tab = document.getElementById(`result-tab-${index}`);

    const count = tab?.querySelector('.result-tab-count');

    if (count) {
        count.textContent =
            state.originalRows.length.toLocaleString('vi-VN');
    }
}

/**
 * Nhận Result Set mới từ Extension Host.
 */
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
window.addEventListener('message', event => {
    const message = event.data;

    if (message.command === 'notifyToast') {
        showToast(message.text, message.type || 'info');

        const activePanel = document.querySelector(
            '.result-grid-panel.active'
        );

        const saveBtn = activePanel
            ? activePanel.querySelector('.result-save-btn')
            : document.getElementById('saveBtn');

        if (saveBtn && message.type === 'error') {
            saveBtn.disabled = false;
            updateSaveButton();
        }

    } else if (message.command === 'resultSetRefreshed') {
        applyRefreshedResultSet(message);

        const panel = document.getElementById(
            `result-panel-${message.resultSetIndex}`
        );

        const saveBtn = panel?.querySelector('.result-save-btn');

        if (saveBtn) {
            saveBtn.disabled = false;
        }

    } else if (message.command === 'resultSetCommitted') {
        clearCommittedResultSetChanges(
            Number(message.resultSetIndex)
        );
    } else if (message.command === 'columnLabelUpdated') {
        const table = String(message.table || '');
        const column = String(message.column || '').toLowerCase();
        const label = String(message.label || '');

        for (const state of resultSetStates) {
            if (
                String(state.currentTableName || '').toLowerCase() !==
                table.toLowerCase()
            ) {
                continue;
            }

            const columnConfig =
                state.displayLabels.columns[column] || {};
            if (label) {
                columnConfig.label = label;
            } else {
                delete columnConfig.label;
            }
            state.displayLabels.columns[column] = columnConfig;
        }

        const activeRoot =
            document.querySelector('.result-grid-panel.active') ||
            document.querySelector('.table-container');
        activeRoot?.querySelectorAll('th[data-col]').forEach(header => {
            if (header.dataset.col?.toLowerCase() !== column) {
                return;
            }

            const state = getActiveGridResultSet().state;
            const pkPrefix = state.pkList
                .map(key => key.toLowerCase())
                .includes(column)
                ? '🔑 '
                : '';
            header.textContent =
                `${pkPrefix}${getColumnDisplayName(header.dataset.col)}`;
        });
    } else if (message.command === 'valueLabelUpdated') {
        const table = String(message.table || '');
        const column = String(message.column || '').toLowerCase();
        const value = String(message.value ?? '');
        const label = String(message.label || '');

        for (const state of resultSetStates) {
            if (
                String(state.currentTableName || '').toLowerCase() !==
                table.toLowerCase()
            ) {
                continue;
            }

            const columnConfig =
                state.displayLabels.columns[column] || {};
            columnConfig.values = {
                ...(columnConfig.values || {})
            };
            if (label) {
                columnConfig.values[value] = label;
            } else {
                delete columnConfig.values[value];
                if (Object.keys(columnConfig.values).length === 0) {
                    delete columnConfig.values;
                }
            }
            state.displayLabels.columns[column] = columnConfig;
        }

        const activeRoot =
            document.querySelector('.result-grid-panel.active') ||
            document.querySelector('.table-container');
        activeRoot?.querySelectorAll('td[data-col]').forEach(cell => {
            if (cell.dataset.col?.toLowerCase() !== column) {
                return;
            }

            const rawValue = getCellRawValue(cell);
            if (rawValue !== undefined && getRawCellText(rawValue) === value) {
                setCellDisplayContent(cell, cell.dataset.col, rawValue);
            }
        });
    } else if (message.command === 'globalValueLabelUpdated') {
        const value = String(message.value ?? '');
        const label = String(message.label || '');
        for (const state of resultSetStates) {
            state.displayLabels.globalValues = {
                ...(state.displayLabels.globalValues || {})
            };
            if (label) state.displayLabels.globalValues[value] = label;
            else delete state.displayLabels.globalValues[value];
        }
        const activeRoot = document.querySelector('.result-grid-panel.active') || document.querySelector('.table-container');
        activeRoot?.querySelectorAll('td[data-col]').forEach(cell => {
            const rawValue = getCellRawValue(cell);
            if (rawValue !== undefined && getRawCellText(rawValue) === value) {
                setCellDisplayContent(cell, cell.dataset.col, rawValue);
            }
        });
    } else if (message.command === 'columnOptionsUpdated') {
        const table = String(message.table || '').toLowerCase();
        const column = String(message.column || '').toLowerCase();
        const options = Array.isArray(message.options) ? message.options : [];
        const allowNull = message.allowNull === true;

        for (const state of resultSetStates) {
            if (String(state.currentTableName || '').toLowerCase() !== table) {
                continue;
            }
            const columnConfig = state.displayLabels.columns[column] || {};
            const optionValues = new Set(options.map(option => String(option.value)));
            if (columnConfig.values) {
                for (const value of optionValues) {
                    delete columnConfig.values[value];
                }
                if (Object.keys(columnConfig.values).length === 0) {
                    delete columnConfig.values;
                }
            }
            if (options.length > 0) columnConfig.options = options;
            else delete columnConfig.options;
            columnConfig.allowNull = allowNull;
            state.displayLabels.columns[column] = columnConfig;
        }

        displayLabels = getActiveGridResultSet().state.displayLabels;
        const activeRoot =
            document.querySelector('.result-grid-panel.active') ||
            document.querySelector('.table-container');
        activeRoot?.querySelectorAll('td[data-col]').forEach(cell => {
            if (cell.dataset.col?.toLowerCase() !== column) return;
            const rawValue = getCellRawValue(cell);
            if (rawValue !== null && rawValue !== undefined) {
                setCellDisplayContent(cell, cell.dataset.col, rawValue);
            }
        });
    } else if (message.command === 'virtualJoinReloaded') {
        const table = String(message.table || '');
        const column = String(message.column || '').toLowerCase();
        const resolved =
            message.resolved &&
            typeof message.resolved === 'object'
                ? message.resolved
                : {};

        for (const state of resultSetStates) {
            if (
                String(state.currentTableName || '').toLowerCase() !==
                table.toLowerCase()
            ) {
                continue;
            }
            const columnConfig =
                state.displayLabels.columns[column] || {};
            columnConfig.resolvedValues = { ...resolved };
            state.displayLabels.columns[column] = columnConfig;
        }

        displayLabels =
            getActiveGridResultSet().state.displayLabels;
        const activeRoot =
            document.querySelector('.result-grid-panel.active') ||
            document.querySelector('.table-container');
        activeRoot?.querySelectorAll('td[data-col]').forEach(cell => {
            if (cell.dataset.col?.toLowerCase() !== column) {
                return;
            }
            const rawValue = getCellRawValue(cell);
            if (rawValue !== null && rawValue !== undefined) {
                setCellDisplayContent(cell, cell.dataset.col, rawValue);
            }
        });
    } else if (message.command === 'virtualJoinConfigured') {
        const table = String(message.table || '');
        const column = String(message.column || '').toLowerCase();

        for (const state of resultSetStates) {
            if (
                String(state.currentTableName || '').toLowerCase() !==
                table.toLowerCase()
            ) {
                continue;
            }
            const columnConfig =
                state.displayLabels.columns[column] || {};
            columnConfig.virtualJoin = message.virtualJoin;
            columnConfig.resolvedValues = {
                ...(message.resolved || {})
            };
            state.displayLabels.columns[column] = columnConfig;
        }

        displayLabels =
            getActiveGridResultSet().state.displayLabels;
        const activeRoot =
            document.querySelector('.result-grid-panel.active') ||
            document.querySelector('.table-container');
        activeRoot?.querySelectorAll('td[data-col]').forEach(cell => {
            if (cell.dataset.col?.toLowerCase() !== column) {
                return;
            }
            const rawValue = getCellRawValue(cell);
            if (rawValue !== null && rawValue !== undefined) {
                setCellDisplayContent(cell, cell.dataset.col, rawValue);
            }
        });
    }
});

function refreshData() {
    vscode.postMessage({ command: 'refresh' });
}

/**
 * Chuyển giữa các Result Grid.
 */
function activateResultTab(index) {
    if (!setActiveGridResultSet(index)) {
        return;
    }

    const tabs = document.querySelectorAll('.result-tab');
    const panels = document.querySelectorAll('.result-grid-panel');

    tabs.forEach((tab, tabIndex) => {
        const active = tabIndex === index;

        tab.classList.toggle('active', active);
        tab.setAttribute('aria-selected', String(active));
    });

    panels.forEach((panel, panelIndex) => {
        panel.classList.toggle('active', panelIndex === index);
    });

    // Khôi phục từ khóa lọc riêng của từng Result Grid.
    const activePanel = document.querySelector(
        `.result-grid-panel[data-result-index="${index}"]`
    );

    const searchInput = document.getElementById('searchInput');

    if (searchInput) {
        searchInput.value = activePanel?.dataset.filter || '';
        filterTable();
    }
}

function filterTable() {
    const input = document.getElementById('searchInput');
    const filter = (input?.value || '').toLowerCase();

    const activePanel = document.querySelector(
        '.result-grid-panel.active'
    );

    if (activePanel) {
        activePanel.dataset.filter = input?.value || '';
    }

    const tbody = activePanel
        ? activePanel.querySelector('tbody')
        : document.getElementById('tableBody');

    if (!tbody) return;

    const rows = tbody.querySelectorAll('tr');

    rows.forEach(tr => {
        const rowText = tr.textContent || tr.innerText || '';

        tr.style.display =
            rowText.toLowerCase().includes(filter)
                ? ''
                : 'none';
    });
}


/**
 * Export dữ liệu Data Grid ra CSV hoặc JSON.
 *
 * Việc thu thập dữ liệu và serialize được giao cho Export Manager.
 */
function exportData(format) {
    const exportManager = window.SqlGridExportManager;

    if (!exportManager || typeof exportManager.exportData !== 'function') {
        showToast(
            'Export Manager chưa được tải. Vui lòng tải lại Data Grid.',
            'error'
        );
        return;
    }

    exportManager.exportData(format);
}

/**
 * Export toàn bộ dữ liệu của bảng SQL Server.
 * Chỉ gửi yêu cầu và định dạng, không gửi dữ liệu Grid.
 */
function exportFullTable(format) {
    if (format !== 'csv' && format !== 'json') {
        showToast('Định dạng Export không hợp lệ.', 'error');
        return;
    }

    vscode.postMessage({
        command: 'exportFullTable',
        format
    });
}

function exportFullQuery(format) {
    if (format !== 'csv' && format !== 'json') {
        showToast('Định dạng Export không hợp lệ.', 'error');
        return;
    }

    const activeResult = getActiveGridResultSet();

    if (!activeResult) {
        showToast('Không xác định được Result đang chọn.', 'error');
        return;
    }

    vscode.postMessage({
        command: 'exportFullQuery',
        format,
        resultSetIndex: activeResult.index
    });
}