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
