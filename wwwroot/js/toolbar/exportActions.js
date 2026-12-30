/**
 * Export dữ liệu Data Grid ra CSV hoặc JSON.
 *
 * Việc thu thập dữ liệu và serialize được giao cho Export Manager.
 */
function exportData(format) {
    const exportManager = window.SqlGridExportManager;

    if (!exportManager || typeof exportManager.exportData !== 'function') {
        showToast(
            'Export Manager chưa được tải. Vui lòng tải lại Data Grid.',
            'error'
        );
        return;
    }

    exportManager.exportData(format);
}

/**
 * Export toàn bộ dữ liệu của bảng SQL Server.
 * Chỉ gửi yêu cầu và định dạng, không gửi dữ liệu Grid.
 */
function exportFullTable(format) {
    if (format !== 'csv' && format !== 'json') {
        showToast('Định dạng Export không hợp lệ.', 'error');
        return;
    }

    vscode.postMessage({
        command: 'exportFullTable',
        format
    });
}

function exportFullQuery(format) {
    if (format !== 'csv' && format !== 'json') {
        showToast('Định dạng Export không hợp lệ.', 'error');
        return;
    }

    const activeResult = getActiveGridResultSet();

    if (!activeResult) {
        showToast('Không xác định được Result đang chọn.', 'error');
        return;
    }

    vscode.postMessage({
        command: 'exportFullQuery',
        format,
        resultSetIndex: activeResult.index
    });
}
