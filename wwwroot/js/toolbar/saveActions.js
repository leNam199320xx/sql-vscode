function saveAllChanges() {
    if (!canEdit || !sourceTable) {
        showToast(
            readOnlyReason || 'Result này không hỗ trợ chỉnh sửa.',
            'error'
        );
        return;
    }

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

    const deletesPayload = Array.from(deletedRowSet).map(
        idx => originalRows[idx]
    );

    const createsPayload = newRows.filter(
        row => row !== null
    );

    if (
        editsPayload.length === 0 &&
        deletesPayload.length === 0 &&
        createsPayload.length === 0
    ) {
        showToast('Không có thay đổi nào để lưu.', 'info');
        return;
    }

    const activePanel = document.querySelector(
        '.result-grid-panel.active'
    );

    const saveBtn = activePanel
        ? activePanel.querySelector('.result-save-btn')
        : document.getElementById('saveBtn');

    if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = '⏳ Đang lưu...';
    }

    vscode.postMessage({
        command: 'saveAll',

        // Xác định chính xác Result Set cần lưu.
        resultSetIndex: activeResultSetIndex,

        // Không lấy tên bảng từ Webview để quyết định SQL.
        creates: createsPayload,
        edits: editsPayload,
        deletes: deletesPayload
    });
}

/**
 * Render lại bảng của một Result Set.
 *
 * Không thay thế các Result Panel khác.
 */
