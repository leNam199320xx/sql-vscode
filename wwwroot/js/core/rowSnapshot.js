/**
 * Lấy snapshot hiện tại của một dòng.
 *
 * Kết hợp:
 * - Original row
 * - Pending edits
 *
 * Không thay đổi dữ liệu nguồn.
 *
 * @param {number} rowIndex
 * @returns {Object|null}
 */
function getCurrentRowSnapshot(rowIndex) {
    if (
        !Number.isInteger(rowIndex) ||
        rowIndex < 0 ||
        rowIndex >= originalRows.length
    ) {
        return null;
    }

    const source = originalRows[rowIndex];

    if (!source || typeof source !== 'object') {
        return null;
    }

    const snapshot = {};

    for (const col of columns) {
        snapshot[col] = source[col];
    }

    const edits = pendingEdits[rowIndex];

    if (edits && typeof edits === 'object') {
        for (const [col, value] of Object.entries(edits)) {
            if (columns.includes(col)) {
                snapshot[col] = value;
            }
        }
    }

    return snapshot;
}
