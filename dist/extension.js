"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/extension.ts
var extension_exports = {};
__export(extension_exports, {
  activate: () => activate,
  deactivate: () => deactivate
});
module.exports = __toCommonJS(extension_exports);
var vscode3 = __toESM(require("vscode"));
var fs2 = __toESM(require("fs"));

// src/grid/gridStyles.ts
function getGridStyles() {
  return `
        body {
            font-family: var(--vscode-font-family);
            font-size: var(--vscode-font-size);
            color: var(--vscode-foreground);
            background-color: var(--vscode-editor-background);
            margin: 0;
            padding: 16px;
        }
        .toolbar {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 10px;
            gap: 10px;
            flex-wrap: wrap;
        }
        .left-group, .right-group {
            display: flex;
            align-items: center;
            gap: 8px;
            flex-wrap: wrap;
        }
        .title { font-weight: bold; font-size: 14px; }
        .badge {
            font-size: 11px;
            padding: 2px 8px;
            border-radius: 10px;
            font-weight: 500;
        }
        .badge.cache { background-color: var(--vscode-badge-background); color: var(--vscode-badge-foreground); }
        .badge.live { background-color: #1e4620; color: #a3e635; }
        .badge.pk { background-color: #1e3a5f; color: #7dd3fc; }
        .badge.nopk { background-color: #5c3a10; color: #fdba74; }
        button {
            padding: 5px 10px;
            background-color: var(--vscode-button-background);
            color: var(--vscode-button-foreground);
            border: none;
            cursor: pointer;
            font-size: 12px;
            border-radius: 2px;
        }
        button:hover { background-color: var(--vscode-button-hoverBackground); }
        .btn-create { background-color: #2563eb; color: #fff; }
        .btn-create:hover { background-color: #1d4ed8; }
        .btn-save {
            background-color: #16a34a;
            color: #ffffff;
            font-weight: 600;
            display: none;
        }
        .btn-save:hover { background-color: #15803d; }
        .icon-btn {
            padding: 2px 5px;
            background: transparent;
            font-size: 13px;
        }
        .icon-btn:hover { background-color: var(--vscode-toolbar-hoverBackground); }
        .icon-btn.danger:hover { background-color: rgba(239, 68, 68, 0.25); }
        .search-box {
            padding: 5px 10px;
            width: 200px;
            background-color: var(--vscode-input-background);
            color: var(--vscode-input-foreground);
            border: 1px solid var(--vscode-input-border);
            outline: none;
        }
        .hint {
            font-size: 11px;
            color: var(--vscode-descriptionForeground);
            margin-bottom: 8px;
        }
        .table-container {
            width: 100%;
            max-height: calc(100vh - 225px);
            overflow: auto;
            border: 1px solid var(--vscode-panel-border);
        }
        table { width: 100%; border-collapse: collapse; white-space: nowrap; }
        th, td {
            padding: 6px 10px;
            text-align: left;
            border-bottom: 1px solid var(--vscode-panel-border);
            border-right: 1px solid var(--vscode-panel-border);
        }
        th {
            position: sticky;
            top: 0;
            background-color: var(--vscode-editorGroupHeader-tabsBackground);
            font-weight: 600;
            z-index: 2;
        }
        .action-col {
            position: sticky;
            left: 0;
            background-color: var(--vscode-editor-background);
            z-index: 1;
            text-align: center;
            width: 65px;
        }
        th.action-col {
            background-color: var(--vscode-editorGroupHeader-tabsBackground);
            z-index: 3;
        }
        tr:hover td { background-color: var(--vscode-list-hoverBackground); }
        .null-val { color: var(--vscode-descriptionForeground); font-style: italic; }
        .getdate-val { color: #38bdf8; font-weight: 600; }
        .pk-cell { opacity: 0.75; cursor: not-allowed; }
        .editable-cell { cursor: cell; }
        td.modified {
            background-color: rgba(234, 179, 8, 0.22) !important;
            outline: 1px solid #eab308;
        }
        tr.new-row td { background-color: rgba(37, 99, 235, 0.16) !important; }
        tr.deleted-row td {
            background-color: rgba(239, 68, 68, 0.22) !important;
            text-decoration: line-through;
            opacity: 0.7;
        }
        .editor-wrapper {
            display: flex;
            flex-direction: column;
            gap: 4px;
            min-width: 150px;
        }
        .cell-editor {
            width: 100%;
            box-sizing: border-box;
            background-color: var(--vscode-input-background);
            color: var(--vscode-input-foreground);
            border: 1px solid var(--vscode-focusBorder);
            padding: 3px 5px;
            font-family: inherit;
            font-size: inherit;
        }
        .quick-actions { display: flex; gap: 4px; }
        .quick-btn {
            padding: 2px 6px;
            font-size: 10px;
            background-color: var(--vscode-badge-background);
            color: var(--vscode-badge-foreground);
            border-radius: 3px;
        }
        .quick-btn:hover { opacity: 0.85; }
        /* Toast Notification n\u1ED5i b\xEAn trong Webview */
        .toast-container {
            position: fixed;
            top: 16px;
            right: 16px;
            z-index: 9999;
            display: flex;
            flex-direction: column;
            gap: 8px;
            pointer-events: none;
        }
        .toast {
            padding: 10px 16px;
            border-radius: 4px;
            font-size: 12px;
            font-weight: 500;
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
            display: flex;
            align-items: center;
            gap: 8px;
            opacity: 0;
            transform: translateY(-10px);
            transition: opacity 0.25s ease, transform 0.25s ease;
            max-width: 380px;
            word-break: break-word;
        }
        .toast.show {
            opacity: 1;
            transform: translateY(0);
        }
        .toast.success {
            background-color: #166534;
            color: #dcfce7;
            border-left: 4px solid #22c55e;
        }
        .toast.error {
            background-color: #991b1b;
            color: #fee2e2;
            border-left: 4px solid #ef4444;
        }
        .toast.info {
            background-color: #1e3a8a;
            color: #dbeafe;
            border-left: 4px solid #3b82f6;
        }
                    /* V\xF9ng nh\u1EADp SQL Command c\xF3 Syntax Highlight */
        .sql-editor-box {
            margin-bottom: 10px;
            border: 1px solid var(--vscode-panel-border);
            background-color: var(--vscode-input-background);
            border-radius: 3px;
        }
        .sql-editor-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 4px 10px;
            background-color: var(--vscode-editorGroupHeader-tabsBackground);
            border-bottom: 1px solid var(--vscode-panel-border);
            font-size: 11px;
        }
        .sql-highlight-wrapper {
            position: relative;
            width: 100%;
            height: 82px;
            overflow: hidden;
        }
        .sql-backdrop, .sql-textarea {
            position: absolute;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            margin: 0;
            padding: 8px 10px;
            border: none;
            box-sizing: border-box;
            font-family: var(--vscode-editor-font-family, Consolas, 'Courier New', monospace);
            font-size: 13px;
            line-height: 1.45;
            white-space: pre-wrap;
            word-wrap: break-word;
            overflow: auto;
        }
        .sql-backdrop {
            z-index: 1;
            pointer-events: none;
            color: var(--vscode-editor-foreground);
        }
        .sql-textarea {
            z-index: 2;
            background: transparent;
            color: transparent;
            caret-color: var(--vscode-editorCursor-foreground, #ffffff);
            resize: none;
            outline: none;
        }
        .sql-textarea::selection {
            background: rgba(56, 189, 248, 0.3);
        }
        /* M\xE0u \u0111\u1ECBnh ngh\u0129a cho c\xE1c nh\xF3m t\u1EEB kh\xF3a SQL */
        .kw-clause { color: #569cd6; font-weight: bold; }   /* SELECT, FROM, WHERE, UPDATE... */
        .kw-func   { color: #dcdcaa; }                      /* GETDATE, COUNT, SUM, ISNULL... */
        .kw-op     { color: #c586c0; font-weight: bold; }   /* AND, OR, IN, LIKE, JOIN, NULL... */
        .kw-str    { color: #ce9178; }                      /* 'chu\u1ED7i k\xFD t\u1EF1' */
        .kw-num    { color: #b5cea8; }                      /* 123, 45.6 */
        .kw-cmt    { color: #6a9955; font-style: italic; }  /* -- comment */
                /* Dropdown Autocomplete cho SQL Editor */
        .sql-editor-box {
            position: relative; /* L\xE0m g\u1ED1c t\u1ECDa \u0111\u1ED9 cho danh s\xE1ch g\u1EE3i \xFD */
        }
        .autocomplete-list {
            position: absolute;
            top: 100%;
            left: 10px;
            z-index: 1000;
            width: 340px;
            max-height: 200px;
            overflow-y: auto;
            background-color: var(--vscode-editorSuggestWidget-background, #252526);
            border: 1px solid var(--vscode-editorSuggestWidget-border, #454545);
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
            display: none;
            font-family: var(--vscode-editor-font-family, Consolas, monospace);
            font-size: 12px;
        }
        .autocomplete-item {
            padding: 5px 10px;
            cursor: pointer;
            display: flex;
            justify-content: space-between;
            align-items: center;
            color: var(--vscode-editorSuggestWidget-foreground, #cccccc);
        }
        .autocomplete-item:hover, .autocomplete-item.active {
            background-color: var(--vscode-editorSuggestWidget-selectedBackground, #04395e);
            color: #ffffff;
        }
        .ac-type {
            font-size: 10px;
            opacity: 0.75;
            padding: 1px 5px;
            border-radius: 3px;
            background: rgba(255, 255, 255, 0.1);
        }


    `;
}

// src/grid/scripts/stateAndHelpers.ts
function getStateAndHelpersScript(rows, columns, schemaMap, pkSet) {
  const safeJsonData = JSON.stringify(rows).replace(/</g, "\\u003c");
  const safeColumns = JSON.stringify(columns).replace(/</g, "\\u003c");
  const safeSchemaMap = JSON.stringify(schemaMap).replace(/</g, "\\u003c");
  const safePks = JSON.stringify(Array.from(pkSet)).replace(/</g, "\\u003c");
  return `
        const vscode = acquireVsCodeApi();
        const originalRows = ${safeJsonData};
        const columns = ${safeColumns};
        const schemaMap = ${safeSchemaMap};
        const pkSet = new Set(${safePks});

        // B\u1ED9 nh\u1EDB t\u1EA1m theo d\xF5i m\u1ECDi thay \u0111\u1ED5i tr\xEAn giao di\u1EC7n Grid
        const pendingEdits = {};         // { [rowIndex]: { [colName]: newValue } }
        const deletedRowSet = new Set(); // Set<number>
        const newRows = [];              // M\u1EA3ng object d\xF2ng m\u1EDBi (Create / Clone)

        function updateSaveButton() {
            const activeNewRows = newRows.filter(r => r !== null).length;
            const totalChanges = Object.keys(pendingEdits).length + deletedRowSet.size + activeNewRows;
            const btn = document.getElementById('saveBtn');
            const countSpan = document.getElementById('changeCount');

            if (totalChanges > 0) {
                btn.style.display = 'inline-block';
                countSpan.textContent = totalChanges;
            } else {
                btn.style.display = 'none';
            }
        }

        function escapeHtmlClient(str) {
            return String(str)
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;")
                .replace(/"/g, "&quot;")
                .replace(/'/g, "&#039;");
        }
    `;
}

// src/grid/scripts/rowActions.ts
function getRowActionsScript() {
  return `
        // 1. T\u1EA1o d\xF2ng tr\u1EAFng m\u1EDBi (Create)
        function createNewRow() {
            const emptyObj = {};
            for (const col of columns) {
                const lower = col.toLowerCase();
                emptyObj[col] = schemaMap[lower]?.isIdentity ? undefined : null;
            }
            insertNewRowIntoDom(emptyObj);
        }

        // 2. Nh\xE2n b\u1EA3n d\xF2ng c\xF3 s\u1EB5n (Clone) - t\u1EF1 x\xF3a tr\u1ED1ng PK v\xE0 Identity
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

        // Ch\xE8n d\xF2ng m\u1EDBi l\xEAn \u0111\u1EA7u b\u1EA3ng DOM
        function insertNewRowIntoDom(rowObj) {
            const newIdx = newRows.length;
            newRows.push(rowObj);

            const tbody = document.getElementById('tableBody');
            const tr = document.createElement('tr');
            tr.className = 'new-row';
            tr.dataset.newIndex = newIdx;

            let html = '<td class="action-col"><button class="icon-btn danger" title="H\u1EE7y d\xF2ng m\u1EDBi" onclick="removeNewRow(' + newIdx + ', this)">\u274C</button></td>';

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

        // H\u1EE7y b\u1ECF d\xF2ng m\u1EDBi ch\u01B0a l\u01B0u
        function removeNewRow(newIdx, btn) {
            newRows[newIdx] = null;
            const tr = btn.closest('tr');
            if (tr) tr.remove();
            if (newRows.filter(r => r !== null).length === 0) newRows.length = 0;
            updateSaveButton();
        }

        // 3. \u0110\xE1nh d\u1EA5u / B\u1ECF \u0111\xE1nh d\u1EA5u X\xF3a d\xF2ng c\u0169 (Delete)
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

// src/grid/scripts/cellEditor.ts
function getCellEditorScript() {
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
                input.placeholder = 'Nh\u1EADp gi\xE1 tr\u1ECB...';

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
                    getdateBtn.textContent = '\u{1F552} GETDATE()';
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

// src/grid/scripts/toolbarActions.ts
function getToolbarActionsScript() {
  return `
        function showToast(message, type = 'info') {
            const container = document.getElementById('toastContainer');
            if (!container) return;

            const toast = document.createElement('div');
            toast.className = 'toast ' + type;
            const icon = type === 'success' ? '\u2705' : (type === 'error' ? '\u274C' : '\u2139\uFE0F');
            toast.innerHTML = '<span>' + icon + '</span><span>' + escapeHtmlClient(message) + '</span>';

            container.appendChild(toast);
            requestAnimationFrame(() => toast.classList.add('show'));

            setTimeout(() => {
                toast.classList.remove('show');
                setTimeout(() => toast.remove(), 300);
            }, 3500);
        }

        function saveAllChanges() {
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

            const deletesPayload = Array.from(deletedRowSet).map(idx => originalRows[idx]);
            const createsPayload = newRows.filter(r => r !== null);

            if (editsPayload.length === 0 && deletesPayload.length === 0 && createsPayload.length === 0) {
                showToast('Kh\xF4ng c\xF3 thay \u0111\u1ED5i n\xE0o \u0111\u1EC3 l\u01B0u.', 'info');
                return;
            }

            const saveBtn = document.getElementById('saveBtn');
            if (saveBtn) {
                saveBtn.disabled = true;
                saveBtn.textContent = '\u23F3 \u0110ang l\u01B0u...';
            }

            vscode.postMessage({
                command: 'saveAll',
                creates: createsPayload,
                edits: editsPayload,
                deletes: deletesPayload
            });
        }

        window.addEventListener('message', event => {
            const message = event.data;
            if (message.command === 'notifyToast') {
                showToast(message.text, message.type || 'info');
                const saveBtn = document.getElementById('saveBtn');
                if (saveBtn && message.type === 'error') {
                    saveBtn.disabled = false;
                    updateSaveButton();
                }
            }
        });

        function refreshData() {
            vscode.postMessage({ command: 'refresh' });
        }

        function filterTable() {
            const input = document.getElementById("searchInput");
            const filter = input.value.toLowerCase();
            const tr = document.getElementById("tableBody").getElementsByTagName("tr");

            for (let i = 0; i < tr.length; i++) {
                const rowText = tr[i].textContent || tr[i].innerText;
                tr[i].style.display = rowText.toLowerCase().indexOf(filter) > -1 ? "" : "none";
            }
        }

        function exportData(format) {
            if (!originalRows || originalRows.length === 0) {
                showToast('Kh\xF4ng c\xF3 d\u1EEF li\u1EC7u \u0111\u1EC3 xu\u1EA5t.', 'info');
                return;
            }

            let content = '';
            if (format === 'json') {
                content = JSON.stringify(originalRows, null, 2);
            } else if (format === 'csv') {
                const cols = columns.length > 0 ? columns : Object.keys(originalRows[0]);
                const escapeCsvCell = (val) => {
                    if (val === null || val === undefined) return '';
                    const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
                    if (str.includes('"') || str.includes(',') || str.includes('\\n') || str.includes('\\r')) {
                        return '"' + str.replace(/"/g, '""') + '"';
                    }
                    return str;
                };

                const headerLine = cols.map(escapeCsvCell).join(',');
                const dataLines = originalRows.map(row =>
                    cols.map(col => escapeCsvCell(row[col])).join(',')
                );
                content = '\\uFEFF' + [headerLine, ...dataLines].join('\\r\\n');
            }

            vscode.postMessage({
                command: 'exportData',
                format: format,
                content: content
            });
        }
    `;
}

// src/grid/scripts/sqlEditor.ts
function getSqlEditorScript(tableNames = []) {
  const safeTables = JSON.stringify(tableNames).replace(/</g, "\\u003c");
  return `
        const availableTables = ${safeTables};
        const sqlKeywords = [
            'SELECT', 'TOP', 'DISTINCT', 'FROM', 'WHERE', 'AND', 'OR', 'NOT', 'IN', 'IS NULL', 'IS NOT NULL',
            'LIKE', 'BETWEEN', 'ORDER BY', 'GROUP BY', 'HAVING', 'INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'ON',
            'INSERT INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE FROM', 'GETDATE()', 'COUNT(*)', 'SUM()', 'ISNULL()', 'CAST()', 'CONVERT()'
        ];

        var acItems = [];
        var acSelectedIndex = 0;

        function highlightSqlText(rawText) {
            const tokens = [];
            function saveToken(html) {
                const key = '___SQL_TOKEN_' + tokens.length + '___';
                tokens.push(html);
                return key;
            }

            // 1. T\xE1ch v\xE0 t\xF4 m\xE0u comment -- tr\u01B0\u1EDBc (d\xF9ng \\n \u0111\u1EC3 kh\xF4ng v\u1EE1 chu\u1ED7i JS)
            let temp = rawText.replace(/(--[^\\n]*)/g, function (match) {
                return saveToken('<span class="kw-cmt">' + escapeHtmlClient(match) + '</span>');
            });

            // 2. T\xE1ch v\xE0 t\xF4 m\xE0u chu\u1ED7i trong d\u1EA5u nh\xE1y \u0111\u01A1n '...' (h\u1ED7 tr\u1EE3 c\u1EA3 N'...')
            temp = temp.replace(/(N?'[^']*')/g, function (match) {
                return saveToken('<span class="kw-str">' + escapeHtmlClient(match) + '</span>');
            });

            // 3. Escape HTML ph\u1EA7n code c\xF2n l\u1EA1i b\xEAn ngo\xE0i chu\u1ED7i
            let escaped = escapeHtmlClient(temp);

            // 4. T\xF4 m\xE0u s\u1ED1
            escaped = escaped.replace(/\\b(\\d+(\\.\\d+)?)\\b/g, '<span class="kw-num">$1</span>');

            // 5. T\xF4 m\xE0u t\u1EEB kh\xF3a m\u1EC7nh \u0111\u1EC1 ch\xEDnh
            const clauses = /\\b(SELECT|TOP|DISTINCT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|ALTER|DROP|TABLE|ORDER|BY|GROUP|HAVING|AS|ON|CASE|WHEN|THEN|ELSE|END)\\b/gi;
            escaped = escaped.replace(clauses, '<span class="kw-clause">$1</span>');

            // 6. T\xF4 m\xE0u to\xE1n t\u1EED logic & Join
            const operators = /\\b(AND|OR|NOT|IN|IS|NULL|LIKE|BETWEEN|EXISTS|INNER|LEFT|RIGHT|FULL|OUTER|JOIN|UNION|ALL|ASC|DESC)\\b/gi;
            escaped = escaped.replace(operators, '<span class="kw-op">$1</span>');

            // 7. T\xF4 m\xE0u h\xE0m SQL
            const funcs = /\\b(GETDATE|DATEADD|DATEDIFF|COUNT|SUM|AVG|MIN|MAX|ISNULL|COALESCE|CAST|CONVERT|LEN|SUBSTRING|TRIM|LTRIM|RTRIM|UPPER|LOWER)\\b/gi;
            escaped = escaped.replace(funcs, '<span class="kw-func">$1</span>');

            // 8. Kh\xF4i ph\u1EE5c l\u1EA1i c\xE1c chu\u1ED7i v\xE0 comment \u0111\xE3 l\u01B0u
            escaped = escaped.replace(/___SQL_TOKEN_(\\d+)___/g, function (_, idx) {
                return tokens[parseInt(idx, 10)];
            });

            if (rawText.endsWith('\\n')) {
                escaped += ' ';
            }
            return escaped;
        }

        function syncSqlHighlight() {
            const textarea = document.getElementById('sqlCommandInput');
            const backdrop = document.getElementById('sqlBackdrop');
            if (!textarea || !backdrop) return;
            backdrop.innerHTML = highlightSqlText(textarea.value);
            syncSqlScroll();
            triggerAutocomplete();
        }

        function syncSqlScroll() {
            const textarea = document.getElementById('sqlCommandInput');
            const backdrop = document.getElementById('sqlBackdrop');
            if (!textarea || !backdrop) return;
            backdrop.scrollTop = textarea.scrollTop;
            backdrop.scrollLeft = textarea.scrollLeft;
        }

        function getCurrentWordInfo(textarea) {
            const cursorPos = textarea.selectionStart;
            const textBefore = textarea.value.slice(0, cursorPos);
            const match = textBefore.match(/[a-zA-Z0-9_\\[\\].]+$/);
            if (!match) {
                return { word: '', start: cursorPos, end: cursorPos };
            }
            return {
                word: match[0],
                start: cursorPos - match[0].length,
                end: cursorPos
            };
        }

        function triggerAutocomplete(forceShow = false) {
            const textarea = document.getElementById('sqlCommandInput');
            const box = document.getElementById('sqlAutocompleteBox');
            if (!textarea || !box) return;

            const cursorPos = textarea.selectionStart;
            const textBefore = textarea.value.slice(0, cursorPos);
            const { word } = getCurrentWordInfo(textarea);

            const isAfterFromOrJoin = /\\b(FROM|JOIN)\\s+[a-zA-Z0-9_\\[\\].]*$/i.test(textBefore);

            if (!forceShow && !isAfterFromOrJoin && word.length < 1) {
                hideAutocomplete();
                return;
            }

            const query = word.toLowerCase();
            const tableCandidates = [];
            const otherCandidates = [];

            for (const tbl of availableTables) {
                if (!query || tbl.toLowerCase().includes(query)) {
                    tableCandidates.push({ label: tbl, type: 'Table' });
                }
            }

            if (!isAfterFromOrJoin) {
                for (const col of columns) {
                    if (col.toLowerCase().includes(query)) {
                        otherCandidates.push({ label: col, type: 'Column' });
                    }
                }
                for (const kw of sqlKeywords) {
                    if (kw.toLowerCase().startsWith(query) || (query.length >= 2 && kw.toLowerCase().includes(query))) {
                        otherCandidates.push({ label: kw, type: 'Keyword' });
                    }
                }
            }

            acItems = [...tableCandidates, ...otherCandidates].slice(0, 20);
            if (acItems.length === 0) {
                hideAutocomplete();
                return;
            }

            acSelectedIndex = 0;
            renderAutocompleteBox();
        }

        function renderAutocompleteBox() {
            const box = document.getElementById('sqlAutocompleteBox');
            if (!box) return;

            box.innerHTML = acItems.map((item, idx) => {
                const activeClass = idx === acSelectedIndex ? ' active' : '';
                return '<div class="autocomplete-item' + activeClass + '" onmousedown="applyAutocomplete(' + idx + ', event)">' +
                    '<span>' + escapeHtmlClient(item.label) + '</span>' +
                    '<span class="ac-type">' + item.type + '</span>' +
                '</div>';
            }).join('');

            box.style.display = 'block';
        }

        function hideAutocomplete() {
            const box = document.getElementById('sqlAutocompleteBox');
            if (box) box.style.display = 'none';
            acItems = [];
        }

        function applyAutocomplete(index, event) {
            if (event) event.preventDefault();
            const textarea = document.getElementById('sqlCommandInput');
            const selected = acItems[index];
            if (!textarea || !selected) return;

            const { start, end } = getCurrentWordInfo(textarea);
            const before = textarea.value.slice(0, start);
            const after = textarea.value.slice(end);
            const insertText = selected.label + ' ';

            textarea.value = before + insertText + after;
            const newCursorPos = start + insertText.length;
            textarea.setSelectionRange(newCursorPos, newCursorPos);
            textarea.focus();

            hideAutocomplete();
            const backdrop = document.getElementById('sqlBackdrop');
            if (backdrop) backdrop.innerHTML = highlightSqlText(textarea.value);
        }

        function runSqlCommand() {
            hideAutocomplete();
            const textarea = document.getElementById('sqlCommandInput');
            if (!textarea) return;
            const query = textarea.value.trim();
            if (!query) {
                showToast('Vui l\xF2ng nh\u1EADp c\xE2u l\u1EC7nh SQL tr\u01B0\u1EDBc khi ch\u1EA1y.', 'info');
                return;
            }
            vscode.postMessage({
                command: 'runCustomSql',
                query: query
            });
        }

        (function initSqlEditor() {
            const textarea = document.getElementById('sqlCommandInput');
            if (!textarea) return;

            const backdrop = document.getElementById('sqlBackdrop');
            if (backdrop) backdrop.innerHTML = highlightSqlText(textarea.value);

            textarea.addEventListener('keydown', function (e) {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    runSqlCommand();
                    return;
                }

                const box = document.getElementById('sqlAutocompleteBox');
                const isAcOpen = box && box.style.display === 'block' && acItems.length > 0;

                if (e.ctrlKey && e.code === 'Space') {
                    e.preventDefault();
                    triggerAutocomplete(true);
                    return;
                }

                if (isAcOpen) {
                    if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        acSelectedIndex = (acSelectedIndex + 1) % acItems.length;
                        renderAutocompleteBox();
                        return;
                    }
                    if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        acSelectedIndex = (acSelectedIndex - 1 + acItems.length) % acItems.length;
                        renderAutocompleteBox();
                        return;
                    }
                    if (e.key === 'Tab' || e.key === 'Enter') {
                        e.preventDefault();
                        applyAutocomplete(acSelectedIndex);
                        return;
                    }
                    if (e.key === 'Escape') {
                        e.preventDefault();
                        hideAutocomplete();
                        return;
                    }
                }
            });
            textarea.addEventListener('blur', () => {
                setTimeout(hideAutocomplete, 150);
            });
        })();
    `;
}

// src/grid/gridScript.ts
function getGridScript(rows, columns, schemaMap, pkSet, tableNames = []) {
  return [
    getStateAndHelpersScript(rows, columns, schemaMap, pkSet),
    getRowActionsScript(),
    getCellEditorScript(),
    getToolbarActionsScript(),
    getSqlEditorScript(tableNames)
  ].join("\n;\n");
}

// src/grid/gridHtml.ts
function escapeHtml(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}
function buildTableHeader(columns, pkSet, schemaMap, isReadOnly) {
  const headerCells = columns.map((col) => {
    const lowerCol = col.toLowerCase();
    const isPk = pkSet.has(lowerCol);
    const isId = schemaMap[lowerCol]?.isIdentity;
    const dtype = schemaMap[lowerCol]?.dataType || "";
    return `<th title="${escapeHtml(dtype)}">${isPk ? "\u{1F511} " : ""}${escapeHtml(col)}${isId ? " (ID)" : ""}</th>`;
  });
  const actionHeader = isReadOnly ? "" : `<th class="action-col">Thao t\xE1c</th>`;
  return `${actionHeader}${headerCells.join("")}`;
}
function buildTableRows(rows, columns, pkSet, schemaMap, isReadOnly) {
  return rows.map((row, rowIndex) => {
    const actionCell = isReadOnly ? "" : `<td class="action-col">
                    <button class="icon-btn" title="Nh\xE2n b\u1EA3n d\xF2ng n\xE0y (Clone)" onclick="cloneRow(${rowIndex})">\u{1F4CB}</button>
                    <button class="icon-btn danger" title="X\xF3a d\xF2ng n\xE0y (Delete)" onclick="toggleDeleteRow(${rowIndex})">\u{1F5D1}\uFE0F</button>
                   </td>`;
    const cells = columns.map((col) => {
      const lowerCol = col.toLowerCase();
      const isPk = pkSet.has(lowerCol);
      const isId = schemaMap[lowerCol]?.isIdentity || false;
      const dtype = schemaMap[lowerCol]?.dataType || "";
      const val = row[col];
      let displayVal = "";
      let isNull = false;
      if (val === null || val === void 0) {
        displayVal = "NULL";
        isNull = true;
      } else if (val instanceof Date) {
        displayVal = val.toISOString();
      } else if (typeof val === "object") {
        displayVal = JSON.stringify(val);
      } else {
        displayVal = String(val);
      }
      const isLocked = isReadOnly || isPk || isId;
      const classes = [
        isNull ? "null-val" : "",
        isLocked ? isReadOnly ? "" : "pk-cell" : "editable-cell"
      ].filter(Boolean).join(" ");
      return `<td class="${classes}" data-row="${rowIndex}" data-col="${escapeHtml(col)}" data-dtype="${escapeHtml(dtype)}" data-locked="${isLocked}">${escapeHtml(displayVal)}</td>`;
    }).join("");
    return `<tr data-row-index="${rowIndex}">${actionCell}${cells}</tr>`;
  }).join("");
}
function renderGridHtml(title, rows, fromCache, timestamp, primaryKeys = [], schemas = [], currentQuery = "", isReadOnly = false, tableNames = []) {
  const timeStr = new Date(timestamp).toLocaleTimeString("vi-VN");
  const badgeHtml = fromCache ? `<span class="badge cache">\u26A1 T\u1EEB Cache (${timeStr})</span>` : `<span class="badge live">\u{1F7E2} D\u1EEF li\u1EC7u m\u1EDBi (${timeStr})</span>`;
  const modeBadgeHtml = isReadOnly ? `<span class="badge pk">\u{1F441}\uFE0F Custom Query (Ch\u1EC9 xem)</span>` : primaryKeys.length > 0 ? `<span class="badge pk">\u{1F511} Key: ${escapeHtml(primaryKeys.join(", "))}</span>` : `<span class="badge nopk">\u26A0\uFE0F Kh\xF4ng c\xF3 Key (Update theo t\u1EA5t c\u1EA3 c\u1ED9t)</span>`;
  const columns = rows.length > 0 ? Object.keys(rows[0]) : schemas.map((s) => s.columnName);
  const pkSet = new Set(primaryKeys.map((k) => k.toLowerCase()));
  const schemaMap = {};
  for (const s of schemas) {
    schemaMap[s.columnName.toLowerCase()] = s;
  }
  const headerHtml = buildTableHeader(columns, pkSet, schemaMap, isReadOnly);
  const rowsHtml = buildTableRows(rows, columns, pkSet, schemaMap, isReadOnly);
  const crudButtonsHtml = isReadOnly ? "" : `<button class="btn-create" onclick="createNewRow()">\u2795 Th\xEAm d\xF2ng</button>
           <button id="saveBtn" class="btn-save" onclick="saveAllChanges()">\u{1F4BE} L\u01B0u thay \u0111\u1ED5i (<span id="changeCount">0</span>)</button>
           <button onclick="refreshData()">\u{1F504} L\xE0m m\u1EDBi</button>`;
  const hintHtml = isReadOnly ? `<div class="hint">\u{1F4A1} Nh\u1EADp c\xE2u l\u1EC7nh SQL v\xE0o khung tr\xEAn v\xE0 nh\u1EA5n <b>Ctrl + Enter</b> (ho\u1EB7c b\u1EA5m <b>\u25B6 Ch\u1EA1y SQL</b>) \u0111\u1EC3 xem k\u1EBFt qu\u1EA3.</div>` : `<div class="hint">\u{1F4A1} <b>Double-click</b> v\xE0o \xF4 \u0111\u1EC3 s\u1EEDa (hi\u1EC7n n\xFAt g\xE1n nhanh <b>NULL</b> &amp; <b>GETDATE()</b>). B\u1EA5m <b>\u{1F4CB}</b> \u0111\u1EC3 nh\xE2n b\u1EA3n d\xF2ng, <b>\u{1F5D1}\uFE0F</b> \u0111\u1EC3 \u0111\xE1nh d\u1EA5u x\xF3a.</div>`;
  const tableBodyContent = columns.length > 0 ? `<table id="dataTable">
             <thead><tr>${headerHtml}</tr></thead>
             <tbody id="tableBody">${rowsHtml}</tbody>
           </table>` : `<div style="padding: 24px; text-align: center; color: var(--vscode-descriptionForeground);">
             Ch\u01B0a c\xF3 d\u1EEF li\u1EC7u hi\u1EC3n th\u1ECB. H\xE3y nh\u1EADp c\xE2u l\u1EC7nh SQL \u1EDF tr\xEAn v\xE0 nh\u1EA5n <b>Ctrl + Enter</b> \u0111\u1EC3 th\u1EF1c thi.
           </div>`;
  return `<!DOCTYPE html>
    <html lang="vi">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <style>${getGridStyles()}</style>
    </head>
    <body>
        <div id="toastContainer" class="toast-container"></div>
        <div class="toolbar">
            <div class="left-group">
                <span class="title">${escapeHtml(title)} (${rows.length} d\xF2ng)</span>
                ${badgeHtml}
                ${modeBadgeHtml}
            </div>
            <div class="right-group">
                ${crudButtonsHtml}
                <input type="text" id="searchInput" class="search-box" placeholder="L\u1ECDc nhanh d\u1EEF li\u1EC7u..." onkeyup="filterTable()" />
            </div>
            <div class="right-group">
                ${crudButtonsHtml}
                <button onclick="exportData('csv')" title="Xu\u1EA5t d\u1EEF li\u1EC7u hi\u1EC7n t\u1EA1i ra t\u1EC7p CSV">\u{1F4E5} CSV</button>
                <button onclick="exportData('json')" title="Xu\u1EA5t d\u1EEF li\u1EC7u hi\u1EC7n t\u1EA1i ra t\u1EC7p JSON">\u{1F4E5} JSON</button>
                <input type="text" id="searchInput" class="search-box" placeholder="L\u1ECDc nhanh d\u1EEF li\u1EC7u..." onkeyup="filterTable()" />
            </div>
        </div>

        <div class="sql-editor-box">
            <div class="sql-editor-header">
                <span>\u{1F4DD} <b>SQL Command</b> (Nh\u1EA5n <b>Ctrl + Enter</b> \u0111\u1EC3 th\u1EF1c thi, <b>Ctrl + Space</b> \u0111\u1EC3 g\u1EE3i \xFD)</span>
                <button class="btn-create" style="padding: 3px 10px;" onclick="runSqlCommand()">\u25B6 Ch\u1EA1y SQL</button>
            </div>
            <div class="sql-highlight-wrapper">
                <div id="sqlBackdrop" class="sql-backdrop" aria-hidden="true"></div>
                <textarea id="sqlCommandInput" class="sql-textarea" spellcheck="false"
                    oninput="syncSqlHighlight()" onscroll="syncSqlScroll()"
                    placeholder="Nh\u1EADp c\xE2u l\u1EC7nh SQL (VD: SELECT TOP 100 * FROM dbo.Users WHERE Status = 1)..."
                >${escapeHtml(currentQuery)}</textarea>
            </div>
            <!-- B\u1EAET BU\u1ED8C PH\u1EA2I C\xD3 TH\u1EBA N\xC0Y \u0110\u1EC2 HI\u1EC2N TH\u1ECA G\u1EE2I \xDD -->
            <div id="sqlAutocompleteBox" class="autocomplete-list"></div>
        </div>

        ${hintHtml}
        <div class="table-container">
            ${tableBodyContent}
        </div>
        <script>${getGridScript(rows, columns, schemaMap, pkSet, tableNames)}</script>
    </body>
    </html>`;
}

// src/gridView.ts
function getWebviewContent(title, rows, fromCache, timestamp, primaryKeys = [], schemas = [], currentQuery = "", isReadOnly = false, tableNames = []) {
  return renderGridHtml(
    title,
    rows,
    fromCache,
    timestamp,
    primaryKeys,
    schemas,
    currentQuery,
    isReadOnly,
    tableNames
  );
}

// src/dbTreeProvider.ts
var vscode2 = __toESM(require("vscode"));

// src/sqlService.ts
var vscode = __toESM(require("vscode"));
var sql = __toESM(require("mssql"));
var fs = __toESM(require("fs"));
var path = __toESM(require("path"));
var connectionPools = /* @__PURE__ */ new Map();
var queryCache = /* @__PURE__ */ new Map();
var CACHE_TTL_MS = 5 * 60 * 1e3;
function getConnectionKey(cfg) {
  return `${cfg.server}:${cfg.port || 1433}:${cfg.database}:${cfg.user}`;
}
async function getOrCreatePool(cfg) {
  const key = getConnectionKey(cfg);
  const existingPool = connectionPools.get(key);
  if (existingPool && existingPool.connected) {
    return existingPool;
  }
  const { name, ...sqlConfig } = cfg;
  const newPool = new sql.ConnectionPool(sqlConfig);
  await newPool.connect();
  connectionPools.set(key, newPool);
  return newPool;
}
async function fetchTableList(cfg) {
  const pool = await getOrCreatePool(cfg);
  const result = await pool.request().query(`
        SELECT TABLE_SCHEMA + '.' + TABLE_NAME AS FullTableName
        FROM INFORMATION_SCHEMA.TABLES
        WHERE TABLE_TYPE = 'BASE TABLE'
        ORDER BY TABLE_SCHEMA, TABLE_NAME
    `);
  return result.recordset.map((r) => r.FullTableName);
}
async function fetchTableData(cfg, tableName, bypassCache = false) {
  const connKey = getConnectionKey(cfg);
  const cacheKey = `${connKey}::${tableName.toLowerCase()}`;
  const now = Date.now();
  if (!bypassCache && queryCache.has(cacheKey)) {
    const cached = queryCache.get(cacheKey);
    if (now - cached.timestamp < CACHE_TTL_MS) {
      return { rows: cached.data, fromCache: true, timestamp: cached.timestamp };
    }
  }
  const pool = await getOrCreatePool(cfg);
  const safeTableName = tableName.split(".").map((part) => `[${part.replace(/[\[\]]/g, "")}]`).join(".");
  const result = await pool.request().query(`SELECT TOP 200 * FROM ${safeTableName}`);
  const rows = result.recordset || [];
  queryCache.set(cacheKey, { data: rows, timestamp: now });
  return { rows, fromCache: false, timestamp: now };
}
function loadConfigsFromFile() {
  const workspaceFolders = vscode.workspace.workspaceFolders;
  if (!workspaceFolders || workspaceFolders.length === 0) {
    return [];
  }
  const configPath = path.join(workspaceFolders[0].uri.fsPath, "dbconfig.json");
  if (!fs.existsSync(configPath)) {
    return [];
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(configPath, "utf8"));
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}
async function selectDatabaseConfig() {
  const workspaceFolders = vscode.workspace.workspaceFolders;
  if (!workspaceFolders || workspaceFolders.length === 0) {
    vscode.window.showErrorMessage("Vui l\xF2ng m\u1EDF m\u1ED9t th\u01B0 m\u1EE5c (Workspace) \u0111\u1EC3 l\u01B0u v\xE0 \u0111\u1ECDc t\u1EC7p dbconfig.json.");
    return void 0;
  }
  const rootPath = workspaceFolders[0].uri.fsPath;
  const configPath = path.join(rootPath, "dbconfig.json");
  if (!fs.existsSync(configPath)) {
    const sampleConfigs = [
      {
        name: "Local Dev - Database 1",
        user: "sa",
        password: "YourPassword123",
        server: "localhost",
        port: 1433,
        database: "Database1",
        options: { encrypt: false, trustServerCertificate: true }
      }
    ];
    fs.writeFileSync(configPath, JSON.stringify(sampleConfigs, null, 2), "utf8");
    const doc = await vscode.workspace.openTextDocument(configPath);
    await vscode.window.showTextDocument(doc);
    vscode.window.showInformationMessage("\u0110\xE3 t\u1EA1o t\u1EC7p dbconfig.json m\u1EABu. H\xE3y \u0111i\u1EC1n th\xF4ng tin, l\u01B0u l\u1EA1i v\xE0 ch\u1EA1y l\u1EA1i l\u1EC7nh!");
    return void 0;
  }
  const configs = loadConfigsFromFile();
  if (configs.length === 0) {
    vscode.window.showErrorMessage("Danh s\xE1ch k\u1EBFt n\u1ED1i trong dbconfig.json \u0111ang tr\u1ED1ng ho\u1EB7c sai \u0111\u1ECBnh d\u1EA1ng JSON.");
    return void 0;
  }
  if (configs.length === 1) {
    return configs[0];
  }
  const selectedItem = await vscode.window.showQuickPick(
    configs.map((cfg) => {
      const isConnected = connectionPools.get(getConnectionKey(cfg))?.connected;
      return {
        label: `$(database) ${cfg.name || cfg.database}`,
        description: `${cfg.server} \u2022 ${cfg.database} ${isConnected ? "\u{1F7E2} (\u0110ang k\u1EBFt n\u1ED1i)" : ""}`,
        detail: `User: ${cfg.user}`,
        config: cfg
      };
    }),
    { placeHolder: "Ch\u1ECDn k\u1EBFt n\u1ED1i SQL Server...", matchOnDescription: true }
  );
  return selectedItem?.config;
}
async function clearAllPoolsAndCache() {
  queryCache.clear();
  for (const pool of connectionPools.values()) {
    await pool.close();
  }
  connectionPools.clear();
}
async function fetchPrimaryKeys(cfg, tableName) {
  const pool = await getOrCreatePool(cfg);
  const parts = tableName.split(".");
  const schema = parts.length > 1 ? parts[0].replace(/[\[\]]/g, "") : "dbo";
  const table = parts[parts.length - 1].replace(/[\[\]]/g, "");
  const result = await pool.request().input("schema", sql.NVarChar, schema).input("table", sql.NVarChar, table).query(`
            SELECT kcu.COLUMN_NAME
            FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
            JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu
                ON tc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME
                AND tc.TABLE_SCHEMA = kcu.TABLE_SCHEMA
                AND tc.TABLE_NAME = kcu.TABLE_NAME
            WHERE tc.CONSTRAINT_TYPE = 'PRIMARY KEY'
                AND tc.TABLE_SCHEMA = @schema
                AND tc.TABLE_NAME = @table
            ORDER BY kcu.ORDINAL_POSITION
        `);
  return result.recordset.map((r) => r.COLUMN_NAME);
}
async function updateTableRow(cfg, tableName, originalRow, updatedValues, primaryKeys) {
  const pool = await getOrCreatePool(cfg);
  const safeTableName = tableName.split(".").map((part) => `[${part.replace(/[\[\]]/g, "")}]`).join(".");
  const request = pool.request();
  const setClauses = [];
  const whereClauses = [];
  let setIdx = 0;
  for (const [col, newVal] of Object.entries(updatedValues)) {
    const paramName = `set_${setIdx++}`;
    const safeCol = `[${col.replace(/[\[\]]/g, "")}]`;
    request.input(paramName, newVal);
    setClauses.push(`${safeCol} = @${paramName}`);
  }
  if (setClauses.length === 0) {
    return 0;
  }
  const whereColumns = primaryKeys.length > 0 ? primaryKeys : Object.keys(originalRow);
  let whereIdx = 0;
  for (const col of whereColumns) {
    const safeCol = `[${col.replace(/[\[\]]/g, "")}]`;
    const origVal = originalRow[col];
    if (origVal !== null && origVal !== void 0 && typeof origVal === "object" && !(origVal instanceof Date)) {
      continue;
    }
    if (origVal === null || origVal === void 0) {
      whereClauses.push(`${safeCol} IS NULL`);
    } else {
      const paramName = `where_${whereIdx++}`;
      const parsedVal = typeof origVal === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(origVal) ? new Date(origVal) : origVal;
      request.input(paramName, parsedVal);
      whereClauses.push(`${safeCol} = @${paramName}`);
    }
  }
  if (whereClauses.length === 0) {
    throw new Error("Kh\xF4ng x\xE1c \u0111\u1ECBnh \u0111\u01B0\u1EE3c \u0111i\u1EC1u ki\u1EC7n WHERE h\u1EE3p l\u1EC7 \u0111\u1EC3 c\u1EADp nh\u1EADt d\xF2ng.");
  }
  const topClause = primaryKeys.length > 0 ? "" : "TOP (1)";
  const query = `UPDATE ${topClause} ${safeTableName} SET ${setClauses.join(", ")} WHERE ${whereClauses.join(" AND ")}`;
  const result = await request.query(query);
  const cacheKey = `${getConnectionKey(cfg)}::${tableName.toLowerCase()}`;
  queryCache.delete(cacheKey);
  return result.rowsAffected[0] || 0;
}
async function fetchTableSchema(cfg, tableName) {
  const pool = await getOrCreatePool(cfg);
  const parts = tableName.split(".");
  const schema = parts.length > 1 ? parts[0].replace(/[\[\]]/g, "") : "dbo";
  const table = parts[parts.length - 1].replace(/[\[\]]/g, "");
  const result = await pool.request().input("schema", sql.NVarChar, schema).input("table", sql.NVarChar, table).query(`
            SELECT 
                c.name AS columnName,
                t.name AS dataType,
                c.is_nullable AS isNullable,
                c.is_identity AS isIdentity
            FROM sys.columns c
            JOIN sys.types t ON c.user_type_id = t.user_type_id
            JOIN sys.tables tb ON c.object_id = tb.object_id
            JOIN sys.schemas s ON tb.schema_id = s.schema_id
            WHERE s.name = @schema AND tb.name = @table
            ORDER BY c.column_id
        `);
  return result.recordset;
}
async function insertTableRow(cfg, tableName, rowValues, schemas) {
  const pool = await getOrCreatePool(cfg);
  const safeTableName = tableName.split(".").map((part) => `[${part.replace(/[\[\]]/g, "")}]`).join(".");
  const identityCols = new Set(
    schemas.filter((s) => s.isIdentity).map((s) => s.columnName.toLowerCase())
  );
  const request = pool.request();
  const cols = [];
  const vals = [];
  let idx = 0;
  for (const [col, val] of Object.entries(rowValues)) {
    if (identityCols.has(col.toLowerCase())) {
      continue;
    }
    if (val === void 0) {
      continue;
    }
    const safeCol = `[${col.replace(/[\[\]]/g, "")}]`;
    cols.push(safeCol);
    if (val === "__GETDATE__") {
      vals.push("GETDATE()");
    } else if (val === null) {
      vals.push("NULL");
    } else {
      const paramName = `ins_${idx++}`;
      const parsedVal = typeof val === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(val) ? new Date(val) : val;
      request.input(paramName, parsedVal);
      vals.push(`@${paramName}`);
    }
  }
  if (cols.length === 0) {
    const result2 = await request.query(`INSERT INTO ${safeTableName} DEFAULT VALUES`);
    queryCache.delete(`${getConnectionKey(cfg)}::${tableName.toLowerCase()}`);
    return result2.rowsAffected[0] || 0;
  }
  const query = `INSERT INTO ${safeTableName} (${cols.join(", ")}) VALUES (${vals.join(", ")})`;
  const result = await request.query(query);
  queryCache.delete(`${getConnectionKey(cfg)}::${tableName.toLowerCase()}`);
  return result.rowsAffected[0] || 0;
}
async function deleteTableRow(cfg, tableName, originalRow, primaryKeys) {
  const pool = await getOrCreatePool(cfg);
  const safeTableName = tableName.split(".").map((part) => `[${part.replace(/[\[\]]/g, "")}]`).join(".");
  const request = pool.request();
  const whereClauses = [];
  const whereColumns = primaryKeys.length > 0 ? primaryKeys : Object.keys(originalRow);
  let whereIdx = 0;
  for (const col of whereColumns) {
    const safeCol = `[${col.replace(/[\[\]]/g, "")}]`;
    const origVal = originalRow[col];
    if (origVal !== null && origVal !== void 0 && typeof origVal === "object" && !(origVal instanceof Date)) {
      continue;
    }
    if (origVal === null || origVal === void 0) {
      whereClauses.push(`${safeCol} IS NULL`);
    } else {
      const paramName = `del_${whereIdx++}`;
      const parsedVal = typeof origVal === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(origVal) ? new Date(origVal) : origVal;
      request.input(paramName, parsedVal);
      whereClauses.push(`${safeCol} = @${paramName}`);
    }
  }
  if (whereClauses.length === 0) {
    throw new Error("Kh\xF4ng x\xE1c \u0111\u1ECBnh \u0111\u01B0\u1EE3c \u0111i\u1EC1u ki\u1EC7n WHERE h\u1EE3p l\u1EC7 \u0111\u1EC3 x\xF3a d\xF2ng.");
  }
  const topClause = primaryKeys.length > 0 ? "" : "TOP (1)";
  const query = `DELETE ${topClause} FROM ${safeTableName} WHERE ${whereClauses.join(" AND ")}`;
  const result = await request.query(query);
  queryCache.delete(`${getConnectionKey(cfg)}::${tableName.toLowerCase()}`);
  return result.rowsAffected[0] || 0;
}
async function executeCustomSql(cfg, rawQuery) {
  const pool = await getOrCreatePool(cfg);
  const cleanedQuery = rawQuery.replace(/^\s*GO\s*$/gim, ";");
  const result = await pool.request().query(cleanedQuery);
  const recordsets = Array.isArray(result.recordsets) ? result.recordsets : [];
  const lastRecordset = recordsets.length > 0 ? recordsets[recordsets.length - 1] : result.recordset || [];
  const rowsAffected = Array.isArray(result.rowsAffected) ? result.rowsAffected.reduce((sum, n) => sum + n, 0) : 0;
  return { rows: lastRecordset, rowsAffected };
}

// src/dbTreeProvider.ts
var DbTreeItem = class extends vscode2.TreeItem {
  constructor(label, collapsibleState, itemType, dbConfig, tableName) {
    super(label, collapsibleState);
    this.label = label;
    this.collapsibleState = collapsibleState;
    this.itemType = itemType;
    this.dbConfig = dbConfig;
    this.tableName = tableName;
    if (itemType === "database") {
      this.iconPath = new vscode2.ThemeIcon("database");
      this.description = `${dbConfig?.server} \u2022 ${dbConfig?.database}`;
      this.contextValue = "databaseItem";
    } else if (itemType === "table") {
      this.iconPath = new vscode2.ThemeIcon("table");
      this.contextValue = "tableItem";
      this.command = {
        command: "sql-table-reader.openTableFromTree",
        title: "M\u1EDF b\u1EA3ng d\u1EEF li\u1EC7u",
        arguments: [this.dbConfig, this.tableName]
      };
    } else {
      this.iconPath = new vscode2.ThemeIcon("info");
    }
  }
  label;
  collapsibleState;
  itemType;
  dbConfig;
  tableName;
};
var SqlTreeDataProvider = class _SqlTreeDataProvider {
  constructor(context) {
    this.context = context;
  }
  context;
  _onDidChangeTreeData = new vscode2.EventEmitter();
  onDidChangeTreeData = this._onDidChangeTreeData.event;
  static CACHE_PREFIX = "sqlTableListCache::";
  filterText = "";
  /**
   * Thiết lập từ khóa lọc và cập nhật giao diện Sidebar
   */
  async setFilter(text) {
    this.filterText = text.trim().toLowerCase();
    await vscode2.commands.executeCommand("setContext", "sqlTablesFiltered", this.filterText.length > 0);
    this._onDidChangeTreeData.fire();
  }
  getFilter() {
    return this.filterText;
  }
  async refresh() {
    const keys = this.context.workspaceState.keys();
    for (const key of keys) {
      if (key.startsWith(_SqlTreeDataProvider.CACHE_PREFIX)) {
        await this.context.workspaceState.update(key, void 0);
      }
    }
    this._onDidChangeTreeData.fire();
  }
  getTreeItem(element) {
    return element;
  }
  async getChildren(element) {
    if (!element) {
      const configs = loadConfigsFromFile();
      if (configs.length === 0) {
        return [
          new DbTreeItem(
            "Ch\u01B0a c\xF3 dbconfig.json (Ch\u1EA1y l\u1EC7nh Read Table \u0111\u1EC3 t\u1EA1o m\u1EABu)",
            vscode2.TreeItemCollapsibleState.None,
            "message"
          )
        ];
      }
      const items = [];
      if (this.filterText) {
        const filterBanner = new DbTreeItem(
          `\u0110ang l\u1ECDc: "${this.filterText}" (B\u1EA5m n\xFAt X\xF3a b\u1ED9 l\u1ECDc \u0111\u1EC3 h\u1EE7y)`,
          vscode2.TreeItemCollapsibleState.None,
          "message"
        );
        filterBanner.iconPath = new vscode2.ThemeIcon("filter-filled");
        items.push(filterBanner);
      }
      for (const cfg of configs) {
        const storageKey = _SqlTreeDataProvider.CACHE_PREFIX + getConnectionKey(cfg);
        const hasCache = this.context.workspaceState.get(storageKey) !== void 0;
        const state = hasCache || this.filterText ? vscode2.TreeItemCollapsibleState.Expanded : vscode2.TreeItemCollapsibleState.Collapsed;
        items.push(
          new DbTreeItem(
            cfg.name || cfg.database || "SQL Server",
            state,
            "database",
            cfg
          )
        );
      }
      return items;
    }
    if (element.itemType === "database" && element.dbConfig) {
      const cfg = element.dbConfig;
      const storageKey = _SqlTreeDataProvider.CACHE_PREFIX + getConnectionKey(cfg);
      let tables = this.context.workspaceState.get(storageKey);
      if (!tables) {
        try {
          tables = await fetchTableList(cfg);
          if (tables.length > 0) {
            await this.context.workspaceState.update(storageKey, tables);
          }
        } catch (err) {
          vscode2.window.showErrorMessage(`L\u1ED7i k\u1EBFt n\u1ED1i [${cfg.name || cfg.database}]: ${err.message}`);
          return [new DbTreeItem(`L\u1ED7i k\u1EBFt n\u1ED1i: ${err.message}`, vscode2.TreeItemCollapsibleState.None, "message")];
        }
      }
      if (!tables || tables.length === 0) {
        return [new DbTreeItem("(Kh\xF4ng c\xF3 b\u1EA3ng n\xE0o)", vscode2.TreeItemCollapsibleState.None, "message")];
      }
      const filteredTables = this.filterText ? tables.filter((tbl) => tbl.toLowerCase().includes(this.filterText)) : tables;
      if (filteredTables.length === 0) {
        return [
          new DbTreeItem(
            `(Kh\xF4ng t\xECm th\u1EA5y b\u1EA3ng kh\u1EDBp "${this.filterText}")`,
            vscode2.TreeItemCollapsibleState.None,
            "message"
          )
        ];
      }
      return filteredTables.map(
        (tbl) => new DbTreeItem(tbl, vscode2.TreeItemCollapsibleState.None, "table", cfg, tbl)
      );
    }
    return [];
  }
};

// src/extension.ts
async function getCachedOrLiveTables(context, cfg) {
  const storageKey = "sqlTableListCache::" + getConnectionKey(cfg);
  let tables = context.workspaceState.get(storageKey);
  if (!tables || tables.length === 0) {
    try {
      tables = await fetchTableList(cfg);
      if (tables.length > 0) {
        await context.workspaceState.update(storageKey, tables);
      }
    } catch {
      tables = [];
    }
  }
  return tables || [];
}
async function handleExportMessage(panel, message, defaultBaseName) {
  const ext = message.format === "csv" ? "csv" : "json";
  const cleanName = defaultBaseName.replace(/[^a-zA-Z0-9._-]/g, "_");
  const saveUri = await vscode3.window.showSaveDialog({
    defaultUri: vscode3.Uri.file(`${cleanName}.${ext}`),
    filters: ext === "csv" ? { "CSV Files": ["csv"] } : { "JSON Files": ["json"] }
  });
  if (!saveUri) {
    return;
  }
  try {
    fs2.writeFileSync(saveUri.fsPath, message.content, "utf8");
    panel.webview.postMessage({
      command: "notifyToast",
      type: "success",
      text: `\u0110\xE3 xu\u1EA5t t\u1EC7p th\xE0nh c\xF4ng: ${saveUri.fsPath}`
    });
  } catch (err) {
    panel.webview.postMessage({
      command: "notifyToast",
      type: "error",
      text: `L\u1ED7i l\u01B0u t\u1EC7p: ${err.message}`
    });
  }
}
async function openCustomQueryEditor(context, selectedConfig) {
  const dbLabel = selectedConfig.name || selectedConfig.database || "SQL Server";
  const defaultSql = `-- Truy v\u1EA5n tr\xEAn database [${selectedConfig.database}]
SELECT TOP 100 * FROM INFORMATION_SCHEMA.TABLES`;
  const tableNames = await getCachedOrLiveTables(context, selectedConfig);
  const panel = vscode3.window.createWebviewPanel(
    "sqlCustomQuery",
    `[${dbLabel}] SQL Query`,
    vscode3.ViewColumn.One,
    { enableScripts: true }
  );
  panel.webview.html = getWebviewContent(
    `${dbLabel} - SQL Query`,
    [],
    false,
    Date.now(),
    [],
    [],
    defaultSql,
    true,
    tableNames
    // <-- Sửa [] thành tableNames
  );
  panel.webview.onDidReceiveMessage(
    async (message) => {
      if (message.command === "runCustomSql") {
        try {
          const { rows: customRows, rowsAffected } = await executeCustomSql(
            selectedConfig,
            message.query
          );
          panel.webview.html = getWebviewContent(
            `${dbLabel} - K\u1EBFt qu\u1EA3 truy v\u1EA5n`,
            customRows,
            false,
            Date.now(),
            [],
            [],
            message.query,
            true,
            tableNames
            // <-- Sửa [] thành tableNames
          );
          setTimeout(() => {
            panel.webview.postMessage({
              command: "notifyToast",
              type: "success",
              text: customRows.length > 0 ? `Truy v\u1EA5n tr\u1EA3 v\u1EC1 ${customRows.length} d\xF2ng.` : `Th\u1EF1c thi th\xE0nh c\xF4ng (${rowsAffected} d\xF2ng b\u1ECB \u1EA3nh h\u01B0\u1EDFng).`
            });
          }, 150);
        } catch (err) {
          panel.webview.postMessage({
            command: "notifyToast",
            type: "error",
            text: `L\u1ED7i SQL: ${err.message}`
          });
        }
      } else if (message.command === "exportData") {
        await handleExportMessage(panel, message, `${dbLabel}_query_result`);
      }
    },
    void 0,
    context.subscriptions
  );
}
async function openTableGrid(context, selectedConfig, tableName) {
  const dbLabel = selectedConfig.name || selectedConfig.database || "SQL Server";
  const defaultQuery = `SELECT TOP 200 * FROM ${tableName}`;
  await vscode3.window.withProgress(
    {
      location: vscode3.ProgressLocation.Notification,
      title: `\u0110ang t\u1EA3i ${tableName} (${dbLabel})...`,
      cancellable: false
    },
    async () => {
      try {
        const [{ rows, fromCache, timestamp }, primaryKeys, schemas, tableNames] = await Promise.all([
          fetchTableData(selectedConfig, tableName, false),
          fetchPrimaryKeys(selectedConfig, tableName),
          fetchTableSchema(selectedConfig, tableName),
          getCachedOrLiveTables(context, selectedConfig)
        ]);
        const panel = vscode3.window.createWebviewPanel(
          "sqlDataGrid",
          `[${dbLabel}] ${tableName}`,
          vscode3.ViewColumn.One,
          { enableScripts: true }
        );
        panel.webview.html = getWebviewContent(
          `${dbLabel} - ${tableName}`,
          rows,
          fromCache,
          timestamp,
          primaryKeys,
          schemas,
          defaultQuery,
          false,
          tableNames
        );
        panel.webview.onDidReceiveMessage(
          async (message) => {
            if (message.command === "refresh") {
              try {
                const fresh = await fetchTableData(selectedConfig, tableName, true);
                panel.webview.html = getWebviewContent(
                  `${dbLabel} - ${tableName}`,
                  fresh.rows,
                  fresh.fromCache,
                  fresh.timestamp,
                  primaryKeys,
                  schemas,
                  defaultQuery,
                  false,
                  tableNames
                );
                setTimeout(() => {
                  panel.webview.postMessage({
                    command: "notifyToast",
                    type: "info",
                    text: `\u0110\xE3 l\xE0m m\u1EDBi d\u1EEF li\u1EC7u b\u1EA3ng ${tableName}`
                  });
                }, 150);
              } catch (err) {
                panel.webview.postMessage({
                  command: "notifyToast",
                  type: "error",
                  text: `L\u1ED7i l\xE0m m\u1EDBi: ${err.message}`
                });
              }
            } else if (message.command === "saveAll") {
              try {
                let inserted = 0;
                let updated = 0;
                let deleted = 0;
                for (const newRow of message.creates || []) {
                  inserted += await insertTableRow(selectedConfig, tableName, newRow, schemas);
                }
                for (const item of message.edits || []) {
                  updated += await updateTableRow(
                    selectedConfig,
                    tableName,
                    item.originalRow,
                    item.updatedValues,
                    primaryKeys
                  );
                }
                for (const delRow of message.deletes || []) {
                  deleted += await deleteTableRow(selectedConfig, tableName, delRow, primaryKeys);
                }
                const fresh = await fetchTableData(selectedConfig, tableName, true);
                panel.webview.html = getWebviewContent(
                  `${dbLabel} - ${tableName}`,
                  fresh.rows,
                  fresh.fromCache,
                  fresh.timestamp,
                  primaryKeys,
                  schemas,
                  defaultQuery,
                  false,
                  tableNames
                );
                setTimeout(() => {
                  panel.webview.postMessage({
                    command: "notifyToast",
                    type: "success",
                    text: `\u0110\xE3 l\u01B0u th\xE0nh c\xF4ng: Th\xEAm ${inserted}, S\u1EEDa ${updated}, X\xF3a ${deleted} d\xF2ng.`
                  });
                }, 150);
              } catch (err) {
                panel.webview.postMessage({
                  command: "notifyToast",
                  type: "error",
                  text: `L\u1ED7i SQL: ${err.message}`
                });
              }
            } else if (message.command === "runCustomSql") {
              try {
                const { rows: customRows, rowsAffected } = await executeCustomSql(
                  selectedConfig,
                  message.query
                );
                const displayRows = customRows.length > 0 ? customRows : rows;
                panel.webview.html = getWebviewContent(
                  `${dbLabel} - K\u1EBFt qu\u1EA3 truy v\u1EA5n`,
                  displayRows,
                  false,
                  Date.now(),
                  [],
                  [],
                  message.query,
                  true,
                  tableNames
                );
                setTimeout(() => {
                  panel.webview.postMessage({
                    command: "notifyToast",
                    type: "success",
                    text: customRows.length > 0 ? `Truy v\u1EA5n tr\u1EA3 v\u1EC1 ${customRows.length} d\xF2ng.` : `Th\u1EF1c thi th\xE0nh c\xF4ng (${rowsAffected} d\xF2ng b\u1ECB \u1EA3nh h\u01B0\u1EDFng).`
                  });
                }, 150);
              } catch (err) {
                panel.webview.postMessage({
                  command: "notifyToast",
                  type: "error",
                  text: `L\u1ED7i SQL: ${err.message}`
                });
              }
            } else if (message.command === "exportData") {
              await handleExportMessage(panel, message, `${dbLabel}_${tableName}`);
            }
          },
          void 0,
          context.subscriptions
        );
      } catch (err) {
        vscode3.window.showErrorMessage(`L\u1ED7i SQL Server: ${err.message}`);
      }
    }
  );
}
function activate(context) {
  const treeProvider = new SqlTreeDataProvider(context);
  vscode3.window.registerTreeDataProvider("sqlConnectionsView", treeProvider);
  const openFromTreeCmd = vscode3.commands.registerCommand(
    "sql-table-reader.openTableFromTree",
    async (cfg, tableName) => {
      if (cfg && tableName) {
        await openTableGrid(context, cfg, tableName);
      }
    }
  );
  const refreshTreeCmd = vscode3.commands.registerCommand("sql-table-reader.refreshTree", async () => {
    await treeProvider.refresh();
    vscode3.window.showInformationMessage("\u0110\xE3 l\xE0m m\u1EDBi danh s\xE1ch b\u1EA3ng t\u1EEB SQL Server.");
  });
  const readCmd = vscode3.commands.registerCommand("sql-table-reader.readTable", async () => {
    const selectedConfig = await selectDatabaseConfig();
    if (!selectedConfig) {
      return;
    }
    const tableName = await vscode3.window.showInputBox({
      prompt: `[${selectedConfig.name || selectedConfig.database}] Nh\u1EADp t\xEAn b\u1EA3ng mu\u1ED1n \u0111\u1ECDc`,
      placeHolder: "dbo.TenBang"
    });
    if (tableName) {
      await openTableGrid(context, selectedConfig, tableName);
    }
  });
  const clearCacheCmd = vscode3.commands.registerCommand("sql-table-reader.clearCache", async () => {
    await clearAllPoolsAndCache();
    await treeProvider.refresh();
    vscode3.window.showInformationMessage("\u0110\xE3 x\xF3a to\xE0n b\u1ED9 Cache (d\u1EEF li\u1EC7u + danh s\xE1ch b\u1EA3ng) v\xE0 \u0111\xF3ng k\u1EBFt n\u1ED1i.");
  });
  const filterTablesCmd = vscode3.commands.registerCommand("sql-table-reader.filterTables", async () => {
    const keyword = await vscode3.window.showInputBox({
      prompt: "Nh\u1EADp t\u1EEB kh\xF3a \u0111\u1EC3 l\u1ECDc danh s\xE1ch b\u1EA3ng (\u0111\u1EC3 tr\u1ED1ng \u0111\u1EC3 hi\u1EC3n th\u1ECB t\u1EA5t c\u1EA3)",
      placeHolder: "V\xED d\u1EE5: PushNotify, Users, dbo...",
      value: treeProvider.getFilter()
    });
    if (keyword !== void 0) {
      await treeProvider.setFilter(keyword);
    }
  });
  const openQueryEditorCmd = vscode3.commands.registerCommand(
    "sql-table-reader.openQueryEditor",
    async (treeItem) => {
      const cfg = treeItem?.dbConfig || await selectDatabaseConfig();
      if (cfg) {
        await openCustomQueryEditor(context, cfg);
      }
    }
  );
  const clearFilterCmd = vscode3.commands.registerCommand("sql-table-reader.clearFilter", async () => {
    await treeProvider.setFilter("");
  });
  context.subscriptions.push(openFromTreeCmd, refreshTreeCmd, readCmd, clearCacheCmd, openQueryEditorCmd);
}
async function deactivate() {
  await clearAllPoolsAndCache();
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  activate,
  deactivate
});
//# sourceMappingURL=extension.js.map
