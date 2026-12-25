
(function initExportManager() {
    'use strict';

    const GETDATE_TOKEN = '__GETDATE__';

    /**
     * Commit ô đang được chỉnh sửa trước khi thu thập dữ liệu.
     * CellEditor sử dụng blur để xác nhận thay đổi.
     */
    function commitActiveCell() {
        const activeInput = document.querySelector('.cell-editor');

        if (activeInput) {
            activeInput.blur();
        }
    }

    /**
     * Kiểm tra dòng có đang hiển thị trên Grid hay không.
     */
    function isRowVisible(tr) {
        if (!tr || tr.hidden) return false;
        if (tr.style.display === 'none') return false;

        return window.getComputedStyle(tr).display !== 'none';
    }

    /**
     * Chuẩn hóa các giá trị đặc biệt.
     * GETDATE không được thực thi khi Export.
     */
    function normalizeExportValue(value) {
        return value === GETDATE_TOKEN
            ? 'GETDATE()'
            : value;
    }

    /**
     * Chuyển giá trị thành dạng JSON an toàn.
     *
     * BigInt được chuyển thành string để tránh lỗi
     * JSON.stringify không hỗ trợ BigInt.
     */
    function jsonReplacer(key, value) {
        if (typeof value === 'bigint') {
            return value.toString();
        }

        return value;
    }

    /**
     * Serialize object thành JSON.
     */
    function serializeJsonValue(value, space = 0) {
        return JSON.stringify(value, jsonReplacer, space);
    }

    /**
     * Chuyển giá trị thành text dùng cho CSV.
     */
    function convertCsvValue(value) {
        value = normalizeExportValue(value);

        if (value === null || value === undefined) {
            return '';
        }

        if (typeof value === 'bigint') {
            return value.toString();
        }

        if (value instanceof Date) {
            return Number.isNaN(value.getTime())
                ? ''
                : value.toISOString();
        }

        if (typeof Buffer !== 'undefined' && Buffer.isBuffer(value)) {
            return value.toString('base64');
        }

        if (value instanceof Uint8Array) {
            return Array.from(value).join(',');
        }

        if (typeof value === 'object') {
            const json = serializeJsonValue(value);

            return json === undefined ? '' : json;
        }

        return String(value);
    }

    /**
     * Kiểm tra chuỗi có nguy cơ bị Excel thực thi như công thức.
     *
     * Chỉ kiểm tra dữ liệu dạng text.
     * Không chuyển đổi các giá trị số thực sự.
     */
    function isFormulaLikeText(value) {
        if (typeof value !== 'string') return false;

        const candidate = value.replace(
            /^[\u0000-\u0020\uFEFF]+/,
            ''
        );

        if (!candidate) return false;

        const numericPattern =
            /^[+-]?(?:(?:\d+(?:\.\d*)?)|(?:\.\d+))(?:[eE][+-]?\d+)?$/;

        if (numericPattern.test(candidate)) {
            return false;
        }

        return /^[=+\-@]/.test(candidate);
    }

    /**
     * Escape một ô CSV.
     */
    function escapeCsvCell(value) {
        if (value === null || value === undefined) {
            return '';
        }

        const normalizedValue = normalizeExportValue(value);

        let text = convertCsvValue(normalizedValue);

        // Ngăn CSV Formula Injection đối với dữ liệu dạng chuỗi.
        if (
            typeof normalizedValue === 'string' &&
            isFormulaLikeText(text)
        ) {
            text = "'" + text;
        }

        // Escape theo chuẩn CSV.
        if (/[",\r\n]/.test(text)) {
            text = '"' + text.replace(/"/g, '""') + '"';
        }

        return text;
    }

    /**
     * Tạo snapshot của một dòng từ state hiện tại.
     *
     * Không thay đổi originalRows hoặc pendingEdits.
     */
    function createRowSnapshot(state, rowIndex, exportColumns) {
        if (
            !Number.isInteger(rowIndex) ||
            rowIndex < 0 ||
            rowIndex >= state.originalRows.length
        ) {
            return null;
        }

        const source = state.originalRows[rowIndex];

        if (!source || typeof source !== 'object') {
            return null;
        }

        const snapshot = {};
        
        for (const col of exportColumns) {
            snapshot[col] = normalizeExportValue(source[col]);
        }

        const edits = state.pendingEdits[rowIndex];

        if (edits && typeof edits === 'object') {
            for (const [col, value] of Object.entries(edits)) {
                if (exportColumns.includes(col)) {
                    snapshot[col] = normalizeExportValue(value);
                }
            }
        }

        return snapshot;
    }

    /**
     * Tạo bản sao dữ liệu theo danh sách cột.
     */
    function cloneRow(source, columnList) {
        if (!source || typeof source !== 'object') {
            return null;
        }

        const result = {};

        for (const col of columnList) {
            result[col] = normalizeExportValue(source[col]);
        }

        return result;
    }

    /**
     * Lấy state của Result Set đang hoạt động.
     */
    function getCurrentExportState() {
        if (typeof getActiveGridResultSet !== 'function') {
            throw new Error(
                'Không tìm thấy getActiveGridResultSet().'
            );
        }

        const active = getActiveGridResultSet();

        if (
            !active ||
            !active.state ||
            !Number.isInteger(active.index)
        ) {
            throw new Error(
                'Không xác định được Result Set đang hoạt động.'
            );
        }

        return active;
    }

    /**
     * Thu thập dữ liệu hiện tại của Data Grid.
     *
     * Quy tắc:
     * - Chỉ lấy Result Set đang hoạt động.
     * - Original Rows: lấy dữ liệu gốc.
     * - Pending Edits: áp dụng thay đổi chưa lưu.
     * - Deleted Rows: bỏ qua.
     * - New Rows: bổ sung.
     * - Filter: chỉ lấy dòng đang hiển thị.
     * - Ordering: theo thứ tự DOM.
     * - Không chạy lại SQL.
     *
     * @returns {{ rows: Array, columns: Array }}
     */
    function collectExportData() {
        // Phải commit trước khi đọc state.
        commitActiveCell();

        const active = getCurrentExportState();
        const state = active.state;

        const activePanel = document.querySelector(
            '.result-grid-panel.active'
        );

        const tbody = activePanel
            ? activePanel.querySelector('tbody')
            : document.getElementById('tableBody');

        const exportColumns = Array.isArray(state.columns)
            ? state.columns.slice()
            : [];

        if (!tbody) {
            return {
                rows: [],
                columns: exportColumns
            };
        }

        const result = [];

        // Duyệt DOM để bảo toàn thứ tự hiển thị.
        const domRows = Array.from(tbody.children);

        for (const tr of domRows) {
            if (tr.tagName !== 'TR') continue;

            // Không xuất dòng bị ẩn bởi bộ lọc.
            if (!isRowVisible(tr)) continue;

            // Dòng gốc.
            if (tr.dataset.rowIndex !== undefined) {
                const rowIndex = Number.parseInt(
                    tr.dataset.rowIndex,
                    10
                );

                if (!Number.isInteger(rowIndex)) continue;

                // Bỏ qua dòng đã đánh dấu xóa.
                if (state.deletedRowSet.has(rowIndex)) {
                    continue;
                }

                const row = createRowSnapshot(
                    state,
                    rowIndex,
                    exportColumns
                );

                if (row) {
                    result.push(row);
                }

                continue;
            }

            // Dòng mới hoặc dòng được nhân bản.
            if (tr.dataset.newIndex !== undefined) {
                const newIndex = Number.parseInt(
                    tr.dataset.newIndex,
                    10
                );

                if (!Number.isInteger(newIndex)) continue;

                const source = state.newRows[newIndex];

                // Dòng đã bị hủy.
                if (!source || typeof source !== 'object') {
                    continue;
                }

                const row = cloneRow(
                    source,
                    exportColumns
                );

                if (row) {
                    result.push(row);
                }
            }
        }

        return {
            rows: result,
            columns: exportColumns
        };
    }

    /**
     * Chuyển dữ liệu thành CSV.
     *
     * UTF-8 BOM giúp Excel nhận diện tiếng Việt tốt hơn.
     */
    function serializeCsv(rows, exportColumns) {
        const headerLine = exportColumns
            .map(col => escapeCsvCell(col))
            .join(',');

        const dataLines = rows.map(row =>
            exportColumns
                .map(col => escapeCsvCell(row[col]))
                .join(',')
        );

        return '\uFEFF' + [
            headerLine,
            ...dataLines
        ].join('\r\n');
    }

    /**
     * Chuyển dữ liệu thành JSON.
     *
     * BigInt được chuyển thành string.
     * GETDATE token được chuyển thành GETDATE().
     */
    function serializeJson(rows) {
        return serializeJsonValue(rows, 2);
    }

    /**
     * Gửi yêu cầu Export sang Extension Host.
     */
    function exportData(format) {
        try {
            if (format !== 'csv' && format !== 'json') {
                showToast(
                    'Định dạng Export không hợp lệ.',
                    'error'
                );

                return;
            }

            const snapshot = collectExportData();

            if (snapshot.rows.length === 0) {
                showToast(
                    'Không có dữ liệu hiển thị để xuất.',
                    'info'
                );

                return;
            }

            const content = format === 'csv'
                ? serializeCsv(
                    snapshot.rows,
                    snapshot.columns
                )
                : serializeJson(snapshot.rows);

            if (typeof content !== 'string') {
                throw new Error(
                    'Không thể chuyển dữ liệu thành nội dung Export.'
                );
            }

            vscode.postMessage({
                command: 'exportData',
                format,
                content
            });

        } catch (error) {
            console.error('[Export Manager]', error);

            showToast(
                'Lỗi chuẩn bị dữ liệu Export: ' +
                (error?.message || String(error)),
                'error'
            );
        }
    }

    // Public API dùng chung trong Webview.
    window.SqlGridExportManager = Object.freeze({
        collectExportData,
        serializeCsv,
        serializeJson,
        exportData
    });

})();
