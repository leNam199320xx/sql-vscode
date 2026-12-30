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
