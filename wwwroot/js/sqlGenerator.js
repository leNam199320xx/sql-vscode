const selectedRowIndices = new Set();

function updateSelectedCount() {
    const span = document.getElementById('selectedRowCount');
    if (span) span.textContent = selectedRowIndices.size;
}

function onRowCheckboxChange(rowIndex, chk) {
    const tr = document.querySelector('tr[data-row-index="' + rowIndex + '"]');
    if (chk.checked) {
        selectedRowIndices.add(rowIndex);
        if (tr) tr.classList.add('selected-row');
    } else {
        selectedRowIndices.delete(rowIndex);
        if (tr) tr.classList.remove('selected-row');
    }
    updateSelectedCount();
}

function toggleSelectAllRows(masterChk) {
    const checkboxes = document.querySelectorAll('.row-chk');
    checkboxes.forEach(chk => {
        const tr = chk.closest('tr');
        // Chỉ chọn những dòng đang hiển thị (không bị ẩn bởi ô lọc)
        if (tr && tr.style.display === 'none') return;
        chk.checked = masterChk.checked;
        const idx = parseInt(chk.dataset.rowIndex, 10);
        onRowCheckboxChange(idx, chk);
    });
}

// Định dạng giá trị sang cú pháp T-SQL chuẩn
function formatSqlLiteral(val, colName) {
    if (val === null || val === undefined) {
        return 'NULL';
    }
    if (typeof val === 'number' || typeof val === 'boolean') {
        return typeof val === 'boolean' ? (val ? '1' : '0') : String(val);
    }
    const dtype = (schemaMap[colName.toLowerCase()]?.dataType || '').toLowerCase();
    const strVal = typeof val === 'object' ? JSON.stringify(val) : String(val);
    const escapedStr = strVal.replace(/'/g, "''");

    // Các kiểu chuỗi Unicode dùng N'...'
    if (dtype.includes('nvarchar') || dtype.includes('nchar') || dtype.includes('ntext') || /[^\x00-\x7F]/.test(strVal)) {
        return "N'" + escapedStr + "'";
    }
    return "'" + escapedStr + "'";
}

function formatSafeTableName(tbl) {
    return tbl.split('.').map(p => '[' + p.replace(/[\[\]]/g, '') + ']').join('.');
}

function buildWhereClause(row) {
    const pkCols = columns.filter(c => pkSet.has(c.toLowerCase()));
    const whereCols = pkCols.length > 0 ? pkCols : columns;
    const conditions = [];

    for (const col of whereCols) {
        const val = row[col];
        if (val !== null && val !== undefined && typeof val === 'object') continue;
        const safeCol = '[' + col.replace(/[\[\]]/g, '') + ']';
        if (val === null || val === undefined) {
            conditions.push(safeCol + ' IS NULL');
        } else {
            conditions.push(safeCol + ' = ' + formatSqlLiteral(val, col));
        }
    }
    return conditions.join(' AND ');
}

function generateSqlForRows(indices, sqlType) {
    if (!indices || indices.length === 0) {
        showToast('Vui lòng tích chọn ít nhất 1 dòng để sinh câu lệnh SQL.', 'info');
        return;
    }

    const safeTbl = formatSafeTableName(currentTableName);
    const allColsBracket = columns.map(c => '[' + c.replace(/[\[\]]/g, '') + ']');
    const statements = [];

    if (sqlType === 'SELECT') {
        const whereBlocks = indices.map(idx => '(' + buildWhereClause(originalRows[idx]) + ')');
        statements.push('SELECT ' + allColsBracket.join(', ') + '\nFROM ' + safeTbl + '\nWHERE ' + whereBlocks.join('\n   OR ') + ';');
    } else if (sqlType === 'INSERT') {
        // Bỏ qua cột IDENTITY khi sinh INSERT
        const insertCols = columns.filter(c => !schemaMap[c.toLowerCase()]?.isIdentity);
        const colsHeader = insertCols.map(c => '[' + c.replace(/[\[\]]/g, '') + ']').join(', ');

        for (const idx of indices) {
            const row = originalRows[idx];
            const vals = insertCols.map(c => formatSqlLiteral(row[c], c)).join(', ');
            statements.push('INSERT INTO ' + safeTbl + ' (' + colsHeader + ')\nVALUES (' + vals + ');');
        }
    } else if (sqlType === 'UPDATE') {
        // Cập nhật toàn bộ cột trừ Primary Key và Identity
        const updateCols = columns.filter(c => !pkSet.has(c.toLowerCase()) && !schemaMap[c.toLowerCase()]?.isIdentity);
        const targetCols = updateCols.length > 0 ? updateCols : columns;

        for (const idx of indices) {
            const row = originalRows[idx];
            const setPairs = targetCols.map(c => '[' + c.replace(/[\[\]]/g, '') + '] = ' + formatSqlLiteral(row[c], c)).join(',\n    ');
            const whereClause = buildWhereClause(row);
            statements.push('UPDATE ' + safeTbl + '\nSET ' + setPairs + '\nWHERE ' + whereClause + ';');
        }
    } else if (sqlType === 'DELETE') {
        if (pkSet.size === 1) {
            // Nếu có 1 khóa chính -> gộp gọn thành DELETE ... WHERE [Id] IN (1, 2, 3)
            const pkCol = columns.find(c => pkSet.has(c.toLowerCase()));
            const safePk = '[' + pkCol.replace(/[\[\]]/g, '') + ']';
            const inVals = indices.map(idx => formatSqlLiteral(originalRows[idx][pkCol], pkCol)).join(', ');
            statements.push('DELETE FROM ' + safeTbl + '\nWHERE ' + safePk + ' IN (' + inVals + ');');
        } else {
            for (const idx of indices) {
                const whereClause = buildWhereClause(originalRows[idx]);
                statements.push('DELETE FROM ' + safeTbl + '\nWHERE ' + whereClause + ';');
            }
        }
    }

    const finalSql = statements.join('\n\n');

    // 1. Đưa thẳng lên ô SQL Editor và kích hoạt tô màu từ khóa
    const textarea = document.getElementById('sqlCommandInput');
    if (textarea) {
        textarea.value = finalSql;
        const backdrop = document.getElementById('sqlBackdrop');
        if (backdrop) backdrop.innerHTML = highlightSqlText(finalSql);
        textarea.focus();
    }

    // 2. Tự động Copy vào Clipboard để dán sang SSMS / tệp .sql khác
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(finalSql).catch(() => {});
    }

    showToast('Đã sinh lệnh ' + sqlType + ' cho ' + indices.length + ' dòng (đã copy vào Clipboard).', 'success');
}

/**
 * Yêu cầu Extension Host sinh lệnh CREATE TABLE của bảng hiện tại.
 * Kết quả trả về qua message `createTableScript` (xem listener bên dưới).
 */
function generateCreateTableSql() {
    const parts = String(currentTableName || '').split('.');
    const tableName = parts.pop() || '';
    const schemaName = parts.pop() || 'dbo';

    if (!tableName) {
        showToast('Không xác định được tên bảng.', 'error');
        return;
    }

    if (typeof vscode === 'undefined' || !vscode || typeof vscode.postMessage !== 'function') {
        showToast('VS Code API chưa sẵn sàng.', 'error');
        return;
    }

    showToast('Đang lấy lệnh CREATE TABLE của ' + schemaName + '.' + tableName + '...', 'info');
    vscode.postMessage({
        command: 'getCreateTableScript',
        schema: schemaName,
        table: tableName
    });
}

window.addEventListener('message', event => {
    const message = event.data;

    if (!message || typeof message !== 'object') {
        return;
    }

    if (message.command === 'createTableScript') {
        const script = String(message.script || '');

        const textarea = document.getElementById('sqlCommandInput');
        if (textarea) {
            textarea.value = script;
            const backdrop = document.getElementById('sqlBackdrop');
            if (backdrop) backdrop.innerHTML = highlightSqlText(script);
            textarea.focus();
        }

        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(script).catch(() => {});
        }

        showToast('Đã sinh lệnh CREATE TABLE (đã copy vào Clipboard).', 'success');
    } else if (message.command === 'createTableScriptError') {
        showToast('Không lấy được CREATE TABLE: ' + (message.error || ''), 'error');
    }
});

/**
 * Theo dõi bảng đang mở. Extension Host sẽ thông báo khi có dữ liệu mới.
 */
function followCurrentTable() {
    if (typeof vscode === 'undefined' || !vscode || typeof vscode.postMessage !== 'function') {
        return;
    }
    vscode.postMessage({ command: 'followTable' });
}

function unfollowCurrentTable() {
    if (typeof vscode === 'undefined' || !vscode || typeof vscode.postMessage !== 'function') {
        return;
    }
    vscode.postMessage({ command: 'unfollowTable' });
}

function generateBatchSql(sqlType) {
    const sortedIndices = Array.from(selectedRowIndices).sort((a, b) => a - b);
    generateSqlForRows(sortedIndices, sqlType);
}

// Bấm nút 🧾 trên từng dòng để chọn nhanh loại lệnh cần sinh cho riêng dòng đó
function generateSqlForSingleRow(rowIndex) {
    selectedRowIndices.clear();
    document.querySelectorAll('.row-chk').forEach(c => {
        c.checked = false;
        const tr = c.closest('tr');
        if (tr) tr.classList.remove('selected-row');
    });

    const chk = document.querySelector('.row-chk[data-row-index="' + rowIndex + '"]');
    if (chk) {
        chk.checked = true;
        onRowCheckboxChange(rowIndex, chk);
    }
    showToast('Đã chọn dòng #' + (rowIndex + 1) + '. Hãy bấm SELECT / INSERT / UPDATE / DELETE ở thanh trên.', 'info');
}
