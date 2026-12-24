export function getToolbarActionsScript(): string {
    return `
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
                showToast('Không có thay đổi nào để lưu.', 'info');
                return;
            }

            const saveBtn = document.getElementById('saveBtn');
            if (saveBtn) {
                saveBtn.disabled = true;
                saveBtn.textContent = '⏳ Đang lưu...';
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
                showToast('Không có dữ liệu để xuất.', 'info');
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
