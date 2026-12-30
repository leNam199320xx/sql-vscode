(function initColumnLabelEditor() {
    const root = document.querySelector('.table-container');
    if (!root) {
        return;
    }

    root.addEventListener('dblclick', event => {
        const header = event.target.closest('th[data-col]');
        if (!header) {
            return;
        }

        event.preventDefault();
        event.stopPropagation();

        const columnName = header.dataset.col;
        if (!columnName) {
            return;
        }

        vscode.postMessage({
            command: 'editColumnLabel',
            column: columnName,
            table: currentTableName
        });
    });
})();
