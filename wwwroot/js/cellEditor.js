/**
 * Chọn một dải ô theo chiều dọc trong cùng một cột.
 * Ctrl+C sao chép dải đã chọn; dán danh sách nhiều dòng vào ô
 * sẽ phân bổ lần lượt xuống các dòng tiếp theo của chính cột đó.
 */
(function initColumnRangeSelection() {
    let anchor = null;
    let active = false;
    let selectedCells = [];

    function getCell(target) {
        const element = target instanceof Element ? target : target?.parentElement;
        const cell = element?.closest('td[data-col]');
        if (!cell || cell.dataset.locked === 'true') return null;
        if (!cell.closest('.table-container, .result-grid-panel')) return null;
        if (cell.classList.contains('action-col') || cell.querySelector('input, select, button')) return null;
        return cell;
    }

    function clearSelection() {
        selectedCells.forEach(cell => cell.classList.remove('column-range-selected'));
        selectedCells = [];
    }

    function selectRange(from, to) {
        if (!from || !to || from.dataset.col !== to.dataset.col) return;
        const root = from.closest('.result-grid-panel') || from.closest('.table-container');
        if (!root || !root.contains(to)) return;
        const start = Number(from.dataset.row);
        const end = Number(to.dataset.row);
        if (!Number.isInteger(start) || !Number.isInteger(end)) return;

        clearSelection();
        const low = Math.min(start, end);
        const high = Math.max(start, end);
        selectedCells = Array.from(root.querySelectorAll('td[data-col]')).filter(cell =>
            cell.dataset.col === from.dataset.col &&
            cell.dataset.locked !== 'true' &&
            Number(cell.dataset.row) >= low &&
            Number(cell.dataset.row) <= high
        ).sort((a, b) => Number(a.dataset.row) - Number(b.dataset.row));

        selectedCells.forEach(cell => cell.classList.add('column-range-selected'));
    }

    document.addEventListener('mousedown', event => {
        if (event.button !== 0 || event.detail > 1) return;
        const cell = getCell(event.target);
        if (!cell) {
            if (!event.target.closest?.('.column-range-selected')) clearSelection();
            return;
        }
        if (event.target.closest('button, input, select, a')) return;
        anchor = cell;
        active = true;
        clearSelection();
        selectRange(anchor, anchor);
    });

    document.addEventListener('mouseover', event => {
        if (!active || !anchor) return;
        const cell = getCell(event.target);
        if (cell && cell.dataset.col === anchor.dataset.col) {
            selectRange(anchor, cell);
        }
    });

    document.addEventListener('mouseup', () => {
        active = false;
        anchor = null;
    });

    document.addEventListener('copy', event => {
        // Click một ô: copy một giá trị. Kéo chuột: copy toàn bộ dải cùng cột.
        const cells = selectedCells.length
            ? selectedCells
            : [getCell(event.target)].filter(Boolean);
        if (!cells.length || !event.clipboardData) return;

        const columnName = cells[0].dataset.col;
        const sameColumn = cells.every(cell => cell.dataset.col === columnName);
        if (!sameColumn) return;

        event.preventDefault();
        event.clipboardData.setData('text/plain', cells.map(cell => {
            const value = getCellRawValue(cell);
            return value === null || value === undefined ? 'NULL' : getRawCellText(value);
        }).join('\n'));
    });

    function parsePastedValue(text, columnName) {
        const config = displayLabels?.columns?.[columnName.toLowerCase()];
        const trimmed = text.trim();
        if (trimmed.toUpperCase() === 'NULL') {
            const schema = schemaMap?.[columnName.toLowerCase()];
            if (config?.allowNull === false || schema?.isNullable === false) {
                throw new Error('Cột này không cho phép NULL.');
            }
            return null;
        }
        const options = Array.isArray(config?.options) ? config.options : [];
        const match = options.find(option =>
            String(option.value) === trimmed ||
            String(option.label) === trimmed ||
            `${option.label} (${option.value})` === trimmed
        );
        return match ? match.value : text;
    }

    function applyPastedValue(cell, columnName, value) {
        const rowIndex = Number(cell.dataset.row);
        const newRowIndex = Number(cell.dataset.newRow);

        cell.classList.remove('null-val', 'getdate-val', 'modified');

        if (cell.dataset.newRow !== undefined && Number.isInteger(newRowIndex)) {
            if (!newRows[newRowIndex]) return;
            newRows[newRowIndex][columnName] = value;
            if (value === null) {
                cell.textContent = 'NULL';
                cell.classList.add('null-val');
            } else if (value === '__GETDATE__') {
                cell.textContent = 'GETDATE()';
                cell.classList.add('getdate-val');
            } else {
                setCellDisplayContent(cell, columnName, value);
            }
            return;
        }

        if (!Number.isInteger(rowIndex) || !originalRows[rowIndex]) return;
        const original = originalRows[rowIndex]?.[columnName];
        const originalComparable = original === null || original === undefined ? null : String(original);
        const changed = value === '__GETDATE__' ||
            (value === null ? originalComparable !== null : originalComparable !== String(value));

        if (value === null) {
            cell.textContent = 'NULL';
            cell.classList.add('null-val');
        } else if (value === '__GETDATE__') {
            cell.textContent = 'GETDATE()';
            cell.classList.add('getdate-val');
        } else {
            setCellDisplayContent(cell, columnName, value);
        }

        if (changed) {
            cell.classList.add('modified');
            if (!pendingEdits[rowIndex]) pendingEdits[rowIndex] = {};
            pendingEdits[rowIndex][columnName] = value;
        } else if (pendingEdits[rowIndex]) {
            delete pendingEdits[rowIndex][columnName];
            if (Object.keys(pendingEdits[rowIndex]).length === 0) delete pendingEdits[rowIndex];
        }
    }

    document.addEventListener('paste', event => {
        const target = getCell(event.target);
        if (!target) return;

        const text = event.clipboardData?.getData('text/plain');
        if (typeof text !== 'string') return;

        // Hỗ trợ cả một giá trị đơn lẻ và danh sách nhiều dòng.
        const normalized = text.replace(/\r/g, '');
        const values = normalized.split('\n');
        if (values.length > 1 && values[values.length - 1] === '') values.pop();
        if (!values.length) return;

        event.preventDefault();
        const columnName = target.dataset.col;
        const startIndex = Number(target.dataset.row);
        const isNewRowTarget = target.dataset.newRow !== undefined;
        const startNewIndex = Number(target.dataset.newRow);

        const columnSchema = schemaMap?.[columnName.toLowerCase()];
        if (columnSchema?.isComputed || columnSchema?.isRowVersion || columnSchema?.isIdentity) {
            if (typeof showToast === 'function') showToast('Không thể dán vào cột Identity/Computed/RowVersion.', 'error');
            return;
        }

        let parsed;
        try {
            parsed = values.map(value => parsePastedValue(value, columnName));
        } catch (error) {
            if (typeof showToast === 'function') showToast(error.message || 'Giá trị dán không hợp lệ.', 'error');
            return;
        }

        let targets;
        if (isNewRowTarget) {
            // Dòng mới chỉ nhận paste vào chính dòng đó; không tự suy đoán thứ tự hiển thị.
            if (parsed.length > 1) {
                if (typeof showToast === 'function') showToast('Chỉ có thể dán một giá trị vào dòng mới.', 'error');
                return;
            }
            targets = [target];
        } else {
            if (!Number.isInteger(startIndex)) return;
            const root = target.closest('.result-grid-panel') || target.closest('.table-container');
            const rows = Array.from(root.querySelectorAll('td[data-col]')).filter(cell =>
                cell.dataset.col === columnName && cell.dataset.locked !== 'true' &&
                cell.dataset.row !== undefined
            );
            const byIndex = new Map(rows.map(cell => [Number(cell.dataset.row), cell]));
            targets = parsed.map((_, offset) => byIndex.get(startIndex + offset));

            if (targets.some(cell => !cell)) {
                if (typeof showToast === 'function') showToast('Danh sách dán vượt quá số dòng hiện có hoặc gặp ô không thể chỉnh sửa.', 'error');
                return;
            }
        }

        targets.forEach((cell, offset) => applyPastedValue(cell, columnName, parsed[offset]));

        clearSelection();
        if (targets.length > 1) selectRange(targets[0], targets[targets.length - 1]);
        else {
            selectedCells = [targets[0]];
            targets[0].classList.add('column-range-selected');
        }
        updateSaveButton();
        if (typeof showToast === 'function') {
            showToast(
                parsed.length === 1
                    ? `Đã dán giá trị vào cột "${columnName}". Nhấn Lưu thay đổi để ghi xuống database.`
                    : `Đã áp dụng ${parsed.length} giá trị vào cột "${columnName}". Nhấn Lưu thay đổi để ghi xuống database.`,
                'success'
            );
        }
    });
})();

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
                    `${option.label} (${String(option.value)})`,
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