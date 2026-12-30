(function initCellEditor() {
    const editorRoot = document.querySelector('.table-container');
    if (!editorRoot) { return; }

    editorRoot.addEventListener('dblclick', function (e) {
        const td = e.target.closest('td');
        if (!td || td.dataset.locked === 'true' || td.classList.contains('action-col') || td.querySelector('input, select')) {
            return;
        }

        const isNewRow = td.dataset.newRow !== undefined;
        const rowIndex = isNewRow ? parseInt(td.dataset.newRow, 10) : parseInt(td.dataset.row, 10);
        const colName = td.dataset.col;
        const dtype = (td.dataset.dtype || '').toLowerCase();
        const isDateCol = dtype.includes('date') || dtype.includes('time');

        const rawValue = isNewRow
            ? newRows[rowIndex][colName]
            : (pendingEdits[rowIndex]?.hasOwnProperty(colName)
                ? pendingEdits[rowIndex][colName]
                : originalRows[rowIndex][colName]);
        const currentText = (
            rawValue === null ||
            rawValue === undefined ||
            rawValue === '__GETDATE__'
        )
            ? ''
            : getRawCellText(rawValue);

        const wrapper = document.createElement('div');
        wrapper.className = 'editor-wrapper';

        const columnConfig = displayLabels?.columns?.[colName.toLowerCase()];
        const configuredOptions = Array.isArray(columnConfig?.options)
            ? columnConfig.options
            : [];
        const useSelect = configuredOptions.length > 0;
        const input = document.createElement(useSelect ? 'select' : 'input');
        input.className = 'cell-editor';
        if (useSelect) {
            input.add(new Option('-- Chọn giá trị --', '__UNSELECTED__'));
            configuredOptions.forEach((option, index) => {
                const optionElement = new Option(
                    option.label + ' (' + String(option.value) + ')',
                    String(index)
                );
                input.add(optionElement);
                if (String(option.value) === currentText) {
                    optionElement.selected = true;
                }
            });
            if (columnConfig.allowNull === true) {
                input.add(new Option('NULL', '__SQL_NULL__'));
            }
            if (rawValue === null || rawValue === undefined) {
                input.value = columnConfig.allowNull === true ? '__SQL_NULL__' : '__UNSELECTED__';
            }
        } else {
            input.type = 'text';
            input.value = currentText;
            input.placeholder = 'Nhập giá trị...';
        }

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
        if (!useSelect || columnConfig.allowNull === true) {
            btnBar.appendChild(nullBtn);
        }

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
        if (!useSelect) input.select();

        let finished = false;

        function commitValue(finalVal) {
            if (finished) { return; }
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
                setCellDisplayContent(td, colName, finalVal);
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
            if (finished) { return; }
            finished = true;
            td.innerHTML = prevHtml;
        }

        function selectedValue() {
            if (!useSelect) return input.value === 'NULL' ? null : input.value;
            if (input.value === '__SQL_NULL__') return null;
            if (input.value === '__UNSELECTED__') return rawValue;
            const selectedOption = configuredOptions[Number(input.value)];
            return selectedOption ? selectedOption.value : rawValue;
        }

        input.addEventListener('keydown', function (ev) {
            if (ev.key === 'Enter') {
                commitValue(selectedValue());
            } else if (ev.key === 'Escape') {
                cancelEdit();
            }
        });

        input.addEventListener('change', function () {
            if (useSelect) commitValue(selectedValue());
        });

        input.addEventListener('blur', function () {
            commitValue(selectedValue());
        });
    });
})();