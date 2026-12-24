export function getRowActionsScript(): string {
    return `
        // 1. Tạo dòng trắng mới (Create)
        function createNewRow() {
            const emptyObj = {};
            for (const col of columns) {
                const lower = col.toLowerCase();
                emptyObj[col] = schemaMap[lower]?.isIdentity ? undefined : null;
            }
            insertNewRowIntoDom(emptyObj);
        }

        // 2. Nhân bản dòng có sẵn (Clone) - tự xóa trống PK và Identity
        function cloneRow(sourceRowIndex) {
            const source = originalRows[sourceRowIndex];
            const clonedObj = {};
            for (const col of columns) {
                const lower = col.toLowerCase();
                if (schemaMap[lower]?.isIdentity || pkSet.has(lower)) {
                    clonedObj[col] = schemaMap[lower]?.isIdentity ? undefined : null;
                } else {
                    clonedObj[col] = source[col];
                }
            }
            insertNewRowIntoDom(clonedObj);
        }

        // Chèn dòng mới lên đầu bảng DOM
        function insertNewRowIntoDom(rowObj) {
            const newIdx = newRows.length;
            newRows.push(rowObj);

            const tbody = document.getElementById('tableBody');
            const tr = document.createElement('tr');
            tr.className = 'new-row';
            tr.dataset.newIndex = newIdx;

            let html = '<td class="action-col"><button class="icon-btn danger" title="Hủy dòng mới" onclick="removeNewRow(' + newIdx + ', this)">❌</button></td>';

            for (const col of columns) {
                const lower = col.toLowerCase();
                const isId = schemaMap[lower]?.isIdentity || false;
                const dtype = schemaMap[lower]?.dataType || '';
                const val = rowObj[col];

                let displayVal = '';
                let extraClass = '';
                if (isId) {
                    displayVal = '(Auto ID)';
                    extraClass = 'null-val pk-cell';
                } else if (val === null || val === undefined) {
                    displayVal = 'NULL';
                    extraClass = 'null-val editable-cell';
                } else {
                    displayVal = typeof val === 'object' ? JSON.stringify(val) : String(val);
                    extraClass = 'editable-cell';
                }

                html += '<td class="' + extraClass + '" data-new-row="' + newIdx + '" data-col="' + escapeHtmlClient(col) + '" data-dtype="' + escapeHtmlClient(dtype) + '" data-locked="' + isId + '">' + escapeHtmlClient(displayVal) + '</td>';
            }

            tr.innerHTML = html;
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
            const tr = document.querySelector('tr[data-row-index="' + rowIndex + '"]');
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
    `;
}
