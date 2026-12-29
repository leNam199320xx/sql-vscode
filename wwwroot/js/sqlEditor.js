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

    // 1. Tách và tô màu comment -- trước
    let temp = rawText.replace(/(--[^\n]*)/g, function (match) {
        return saveToken('<span class="kw-cmt">' + escapeHtmlClient(match) + '</span>');
    });

    // 2. Tách và tô màu chuỗi trong dấu nháy đơn '...' (hỗ trợ cả N'...')
    temp = temp.replace(/(N?'[^']*')/g, function (match) {
        return saveToken('<span class="kw-str">' + escapeHtmlClient(match) + '</span>');
    });

    // 3. Escape HTML phần code còn lại bên ngoài chuỗi
    let escaped = escapeHtmlClient(temp);

    // 4. Tô màu số
    escaped = escaped.replace(/\b(\d+(\.\d+)?)\b/g, '<span class="kw-num">$1</span>');

    // 5. Tô màu từ khóa mệnh đề chính
    const clauses = /\b(SELECT|TOP|DISTINCT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|ALTER|DROP|TABLE|ORDER|BY|GROUP|HAVING|AS|ON|CASE|WHEN|THEN|ELSE|END)\b/gi;
    escaped = escaped.replace(clauses, '<span class="kw-clause">$1</span>');

    // 6. Tô màu toán tử logic & Join
    const operators = /\b(AND|OR|NOT|IN|IS|NULL|LIKE|BETWEEN|EXISTS|INNER|LEFT|RIGHT|FULL|OUTER|JOIN|UNION|ALL|ASC|DESC)\b/gi;
    escaped = escaped.replace(operators, '<span class="kw-op">$1</span>');

    // 7. Tô màu hàm SQL
    const funcs = /\b(GETDATE|DATEADD|DATEDIFF|COUNT|SUM|AVG|MIN|MAX|ISNULL|COALESCE|CAST|CONVERT|LEN|SUBSTRING|TRIM|LTRIM|RTRIM|UPPER|LOWER)\b/gi;
    escaped = escaped.replace(funcs, '<span class="kw-func">$1</span>');

    // 8. Khôi phục lại các chuỗi và comment đã lưu
    escaped = escaped.replace(/___SQL_TOKEN_(\d+)___/g, function (_, idx) {
        return tokens[parseInt(idx, 10)];
    });

    if (rawText.endsWith('\n')) {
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
    const match = textBefore.match(/[a-zA-Z0-9_\[\].]+$/);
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

    const isAfterFromOrJoin = /\b(FROM|JOIN)\s+[a-zA-Z0-9_\[\].]*$/i.test(textBefore);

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

function runSqlCommand(noCache = false) {
    hideAutocomplete();
    const textarea = document.getElementById('sqlCommandInput');
    if (!textarea) return;
    const query = textarea.value.trim();
    if (!query) {
        showToast('Vui lòng nhập câu lệnh SQL trước khi chạy.', 'info');
        return;
    }
    vscode.postMessage({
        command: 'runCustomSql',
        query: query,
        noCache
    });
}

const paginationState = (typeof initialState !== 'undefined' && initialState.pagination)
    ? initialState.pagination
    : {
        isPaginated: false,
        page: 1,
        pageSize: 100,
        totalRows: 0
    };

const currentPage = paginationState.page;
const totalPages = Math.max(1, Math.ceil(paginationState.totalRows / paginationState.pageSize));

function changeQueryPage(targetPage) {
    if (targetPage < 1 || targetPage > totalPages || targetPage === currentPage) {
        return;
    }
    const textarea = document.getElementById('sqlCommandInput');
    const query = textarea ? textarea.value.trim() : '';
    if (!query) return;

    vscode.postMessage({
        command: 'runCustomSql',
        query: query,
        page: targetPage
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

    // Kéo thả thay đổi chiều cao SQL Editor (#sqlResizer)
    const resizer = document.getElementById('sqlResizer');
    const wrapper = document.getElementById('sqlEditorWrapper');
    if (resizer && wrapper) {
        let isResizing = false;
        let startY = 0;
        let startHeight = 0;

        resizer.addEventListener('mousedown', function (e) {
            isResizing = true;
            startY = e.clientY;
            startHeight = wrapper.offsetHeight;
            resizer.classList.add('resizing');
            document.body.style.cursor = 'ns-resize';
            document.body.style.userSelect = 'none';
            e.preventDefault();
        });

        document.addEventListener('mousemove', function (e) {
            if (!isResizing) return;
            const deltaY = e.clientY - startY;
            const newHeight = Math.min(Math.max(startHeight + deltaY, 55), 500);
            wrapper.style.height = newHeight + 'px';
            syncSqlScroll();
        });

        document.addEventListener('mouseup', function () {
            if (!isResizing) return;
            isResizing = false;
            resizer.classList.remove('resizing');
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
        });
    }
})();

(function initPaginationBar() {
    if (!paginationState.isPaginated) return;

    const bar = document.getElementById('paginationBar');
    const infoText = document.getElementById('pageInfoText');
    const pageLabel = document.getElementById('pageNumberLabel');

    if (!bar || !infoText || !pageLabel) return;

    const startRow = paginationState.totalRows === 0 ? 0 : (currentPage - 1) * paginationState.pageSize + 1;
    const endRow = Math.min(currentPage * paginationState.pageSize, paginationState.totalRows);

    bar.style.display = 'flex';
    infoText.textContent = `Hiển thị dòng ${startRow} – ${endRow} trên tổng số ${paginationState.totalRows} dòng`;
    pageLabel.textContent = `Trang ${currentPage} / ${totalPages}`;

    document.getElementById('btnFirstPage').disabled = currentPage <= 1;
    document.getElementById('btnPrevPage').disabled = currentPage <= 1;
    document.getElementById('btnNextPage').disabled = currentPage >= totalPages;
    document.getElementById('btnLastPage').disabled = currentPage >= totalPages;
})();
