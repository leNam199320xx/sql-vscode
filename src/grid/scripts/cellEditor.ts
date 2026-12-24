export function getCellEditorScript(): string {
    return `
        (function initCellEditor() {
            const dataTable = document.getElementById('dataTable');
            if (!dataTable) return;

            dataTable.addEventListener('dblclick', function (e) {
                const td = e.target.closest('td');
                if (!td || td.dataset.locked === 'true' || td.classList.contains('action-col') || td.querySelector('input')) {
                    return;
                }

                const isNewRow = td.dataset.newRow !== undefined;
                const rowIndex = isNewRow ? parseInt(td.dataset.newRow, 10) : parseInt(td.dataset.row, 10);
                const colName = td.dataset.col;
                const dtype = (td.dataset.dtype || '').toLowerCase();
                const isDateCol = dtype.includes('date') || dtype.includes('time');

                const currentText = (td.classList.contains('null-val') || td.classList.contains('getdate-val'))
                    ? ''
                    : td.textContent;

                const wrapper = document.createElement('div');
                wrapper.className = 'editor-wrapper';

                const input = document.createElement('input');
                input.type = 'text';
                input.className = 'cell-editor';
                input.value = currentText;
                input.placeholder = 'Nhập giá trị...';

                const btnBar = document.createElement('div');
                btnBar.className = 'quick-actions';

                const nullBtn = document.createElement('button');
                nullBtn.type = 'button';
                nullBtn.className = 'quick-btn';
                nullBtn.textContent = 'NULL';
                nullBtn.onmousedown = (ev) => {
                    ev.preventDefault();
                    commitValue(null);
                };
                btnBar.appendChild(nullBtn);

                if (isDateCol) {
                    const getdateBtn = document.createElement('button');
                    getdateBtn.type = 'button';
                    getdateBtn.className = 'quick-btn';
                    getdateBtn.textContent = '🕒 GETDATE()';
                    getdateBtn.onmousedown = (ev) => {
                        ev.preventDefault();
                        commitValue('__GETDATE__');
                    };
                    btnBar.appendChild(getdateBtn);
                }

                wrapper.appendChild(input);
                wrapper.appendChild(btnBar);

                const prevHtml = td.innerHTML;
                td.innerHTML = '';
                td.appendChild(wrapper);
                input.focus();
                input.select();

                let finished = false;

                function commitValue(finalVal) {
                    if (finished) return;
                    finished = true;

                    td.innerHTML = '';
                    td.classList.remove('null-val', 'getdate-val');

                    if (finalVal === null) {
                        td.textContent = 'NULL';
                        td.classList.add('null-val');
                    } else if (finalVal === '__GETDATE__') {
                        td.textContent = 'GETDATE()';
                        td.classList.add('getdate-val');
                    } else {
                        td.textContent = String(finalVal);
                    }

                    if (isNewRow) {
                        newRows[rowIndex][colName] = finalVal;
                    } else {
                        const origVal = originalRows[rowIndex][colName];
                        const origComparable = origVal === null || origVal === undefined ? null : String(origVal);
                        const isChanged = finalVal === '__GETDATE__' ||
                            (finalVal === null && origComparable !== null) ||
                            (finalVal !== null && origComparable !== String(finalVal));

                        if (isChanged) {
                            td.classList.add('modified');
                            if (!pendingEdits[rowIndex]) pendingEdits[rowIndex] = {};
                            pendingEdits[rowIndex][colName] = finalVal;
                        } else {
                            td.classList.remove('modified');
                            if (pendingEdits[rowIndex]) {
                                delete pendingEdits[rowIndex][colName];
                                if (Object.keys(pendingEdits[rowIndex]).length === 0) {
                                    delete pendingEdits[rowIndex];
                                }
                            }
                        }
                    }
                    updateSaveButton();
                }

                function cancelEdit() {
                    if (finished) return;
                    finished = true;
                    td.innerHTML = prevHtml;
                }

                input.addEventListener('keydown', function (ev) {
                    if (ev.key === 'Enter') {
                        commitValue(input.value === 'NULL' ? null : input.value);
                    } else if (ev.key === 'Escape') {
                        cancelEdit();
                    }
                });

                input.addEventListener('blur', function () {
                    commitValue(input.value === 'NULL' ? null : input.value);
                });
            });
        })();
    `;
}
