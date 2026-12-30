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
