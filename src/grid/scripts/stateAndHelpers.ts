import { ColumnSchema } from '../../sqlService';

export function getStateAndHelpersScript(
    rows: any[],
    columns: string[],
    schemaMap: Record<string, ColumnSchema>,
    pkSet: Set<string>
): string {
    const safeJsonData = JSON.stringify(rows).replace(/</g, '\\u003c');
    const safeColumns = JSON.stringify(columns).replace(/</g, '\\u003c');
    const safeSchemaMap = JSON.stringify(schemaMap).replace(/</g, '\\u003c');
    const safePks = JSON.stringify(Array.from(pkSet)).replace(/</g, '\\u003c');

    return `
        const vscode = acquireVsCodeApi();
        const originalRows = ${safeJsonData};
        const columns = ${safeColumns};
        const schemaMap = ${safeSchemaMap};
        const pkSet = new Set(${safePks});

        // Bộ nhớ tạm theo dõi mọi thay đổi trên giao diện Grid
        const pendingEdits = {};         // { [rowIndex]: { [colName]: newValue } }
        const deletedRowSet = new Set(); // Set<number>
        const newRows = [];              // Mảng object dòng mới (Create / Clone)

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
