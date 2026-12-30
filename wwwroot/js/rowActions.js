// 1. Tạo dòng trắng mới (Create)
function createNewRow() {
    if (!canEdit) return;

    const emptyObj = {};

    for (const col of columns) {
        const lower = col.toLowerCase();

        const schema = schemaMap[lower];

        const isGenerated =
            schema?.isIdentity ||
            schema?.isComputed ||
            schema?.isRowVersion ||
            ['timestamp', 'rowversion'].includes(
                String(schema?.dataType || '').toLowerCase()
            );

        emptyObj[col] = isGenerated
            ? undefined
            : null;
    }

    insertNewRowIntoDom(emptyObj);
}

function cloneRow(sourceRowIndex) {
    if (!canEdit) return;

    const source = getCurrentRowSnapshot(sourceRowIndex);

    if (!source) return;

    const clonedObj = {};

    for (const col of columns) {
        const lower = col.toLowerCase();
        const schema = schemaMap[lower];
        const isGenerated =
            schema?.isIdentity ||
            schema?.isComputed ||
            schema?.isRowVersion ||
            ['timestamp', 'rowversion'].includes(
                String(schema?.dataType || '').toLowerCase()
            );

        if (isGenerated) {
            clonedObj[col] = undefined;
        } else if (pkSet.has(lower)) {
            clonedObj[col] = null;
        } else {
            clonedObj[col] = source[col];
        }
    }

    insertNewRowIntoDom(clonedObj);
}

// Chèn dòng mới lên đầu bảng DOM

function insertNewRowIntoDom(rowObj) {
    if (!canEdit) return;

    const newIdx = newRows.length;
    newRows.push(rowObj);

    const activePanel = document.querySelector(
        '.result-grid-panel.active'
    );

    const tbody = activePanel
        ? activePanel.querySelector('.result-grid-body')
        : document.getElementById('tableBody');

    if (!tbody) {
        newRows[newIdx] = null;
        return;
    }

    const tr = document.createElement('tr');

    tr.className = 'new-row';
    tr.dataset.newIndex = newIdx;

    // Grid thường có cột checkbox ở đầu; Result Grid không có cột này.
    // Phải giữ đúng cấu trúc cột của từng loại bảng để dữ liệu không bị lệch.
    const gridLayout = tbody.dataset.gridLayout || (
        tbody.closest('table.result-data-table') ? 'result' : 'table'
    );
    const isResultGrid = gridLayout === 'result';
    const expectedColumnCount = tbody.closest('table')
        ?.querySelector('thead tr')?.children.length;
    const leadingCellCount = isResultGrid ? 1 : 2;

    let html = `
        ${isResultGrid ? '' : `<td class="chk-col"></td>`}
        <td class="action-col">
            <button
                class="icon-btn danger"
                title="Hủy dòng mới"
                onclick="removeNewRow(${newIdx}, this)"
            >❌</button>
        </td>
    `;

    for (const col of columns) {
        const lower = col.toLowerCase();
        const schema = schemaMap[lower];

        const isGenerated =
            schema?.isIdentity ||
            schema?.isComputed ||
            schema?.isRowVersion ||
            ['timestamp', 'rowversion'].includes(
                String(schema?.dataType || '').toLowerCase()
            );
        const dtype = schemaMap[lower]?.dataType || '';
        const val = rowObj[col];

        let displayVal = '';
        let extraClass = '';

        if (isGenerated) {
            displayVal = '(SQL Generated)';
            extraClass = 'null-val pk-cell';
        } else if (val === null || val === undefined) {
            displayVal = 'NULL';
            extraClass = 'null-val editable-cell';
        } else {
            displayVal = getCellDisplayText(col, val);

            extraClass = 'editable-cell';
        }

        html += `
            <td
                class="${extraClass}"
                data-new-row="${newIdx}"
                data-col="${escapeHtmlClient(col)}"
                data-dtype="${escapeHtmlClient(dtype)}"
                data-locked="${isGenerated}"
            >${escapeHtmlClient(displayVal)}</td>
        `;
    }

    tr.innerHTML = html;

    // Kiểm tra cấu trúc hàng mới khớp số cột header trước khi chèn.
    if (Number.isInteger(expectedColumnCount) && tr.children.length !== expectedColumnCount) {
        console.error('[SQL Grid] Row layout mismatch', {
            gridLayout,
            expectedColumnCount,
            actualColumnCount: tr.children.length,
            leadingCellCount
        });
        newRows[newIdx] = null;
        showToast('Không thể tạo dòng: cấu trúc cột của Grid không khớp.', 'error');
        return;
    }

    // Dòng mới được thêm lên đầu đúng Result Grid đang chọn.
    tbody.insertBefore(tr, tbody.firstChild);

    updateSaveButton();
}

// Hủy bỏ dòng mới chưa lưu
function removeNewRow(newIdx, btn) {
    newRows[newIdx] = null;
    const tr = btn.closest('tr');
    if (tr) tr.remove();
    if (newRows.filter(r => r !== null).length === 0) newRows.length = 0;
    updateSaveButton();
}

// 3. Đánh dấu / Bỏ đánh dấu Xóa dòng cũ (Delete)
function toggleDeleteRow(rowIndex) {
    if (!canEdit) return;

    const activePanel = document.querySelector(
        '.result-grid-panel.active'
    );

    const tr = activePanel
        ? activePanel.querySelector(
            `tr[data-row-index="${rowIndex}"]`
        )
        : document.querySelector(
            `tr[data-row-index="${rowIndex}"]`
        );

    if (!tr) return;

    if (deletedRowSet.has(rowIndex)) {
        deletedRowSet.delete(rowIndex);
        tr.classList.remove('deleted-row');
    } else {
        deletedRowSet.add(rowIndex);
        tr.classList.add('deleted-row');
    }

    updateSaveButton();
}