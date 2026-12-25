
/**
 * SQL Editor Pagination
 *
 * Quản lý trạng thái phân trang.
 * Sử dụng DOM có sẵn trong index.html.
 *
 * Public API:
 * - setSqlLastExecutedQuery()
 * - getSqlLastExecutedQuery()
 * - updateSqlPaginationState()
 * - changeQueryPage()
 * - renderSqlPagination()
 * - initializeSqlPagination()
 */

const paginationState =
    typeof initialState !== 'undefined' && initialState.pagination
        ? { ...initialState.pagination }
        : {
            isPaginated: false,
            page: 1,
            pageSize: 100,
            totalRows: 0
        };

let currentPage = Math.max(
    1,
    Number(paginationState.page) || 1
);

let totalPages = Math.max(
    1,
    Math.ceil(
        (Number(paginationState.totalRows) || 0) /
        Math.max(1, Number(paginationState.pageSize) || 100)
    )
);

let sqlLastExecutedQuery = '';

/**
 * Lưu SQL đã thực thi gần nhất.
 */
function setSqlLastExecutedQuery(query) {
    sqlLastExecutedQuery =
        typeof query === 'string' ? query.trim() : '';
}

/**
 * Lấy SQL đã thực thi gần nhất.
 */
function getSqlLastExecutedQuery() {
    return sqlLastExecutedQuery;
}

/**
 * Cập nhật trạng thái phân trang.
 */
function updateSqlPaginationState(state) {
    if (!state || typeof state !== 'object') {
        return;
    }

    Object.assign(paginationState, state);

    currentPage = Math.max(
        1,
        Number(paginationState.page) || 1
    );

    const pageSize = Math.max(
        1,
        Number(paginationState.pageSize) || 100
    );

    const totalRows = Math.max(
        0,
        Number(paginationState.totalRows) || 0
    );

    totalPages = Math.max(
        1,
        Math.ceil(totalRows / pageSize)
    );

    renderSqlPagination();
}

/**
 * Điều hướng trang.
 *
 * Luôn sử dụng SQL đã thực thi gần nhất.
 * Không đọc nội dung textarea tại thời điểm chuyển trang.
 */
function changeQueryPage(targetPage) {
    const page = Number(targetPage);

    if (!Number.isInteger(page)) {
        return;
    }

    if (page < 1 || page > totalPages) {
        return;
    }

    if (page === currentPage) {
        return;
    }

    const query = getSqlLastExecutedQuery();

    if (!query) {
        if (typeof showToast === 'function') {
            showToast(
                'Không tìm thấy câu SQL đã thực thi để phân trang.',
                'warning'
            );
        }

        return;
    }

    if (
        typeof vscode === 'undefined' ||
        !vscode ||
        typeof vscode.postMessage !== 'function'
    ) {
        return;
    }

    vscode.postMessage({
        command: 'runCustomSql',
        query,
        page
    });
}

/**
 * Render pagination.
 *
 * Không tạo DOM mới.
 */
function renderSqlPagination() {
    const bar = document.getElementById('paginationBar');
    const infoText = document.getElementById('pageInfoText');
    const pageLabel = document.getElementById('pageNumberLabel');

    if (!bar || !infoText || !pageLabel) {
        return;
    }

    if (!paginationState.isPaginated) {
        bar.style.display = 'none';
        return;
    }

    const pageSize = Math.max(
        1,
        Number(paginationState.pageSize) || 100
    );

    const totalRows = Math.max(
        0,
        Number(paginationState.totalRows) || 0
    );

    const startRow = totalRows === 0
        ? 0
        : (currentPage - 1) * pageSize + 1;

    const endRow = Math.min(
        currentPage * pageSize,
        totalRows
    );

    bar.style.display = 'flex';

    infoText.textContent =
        `Hiển thị dòng ${startRow} – ${endRow} trên tổng số ${totalRows} dòng`;

    pageLabel.textContent =
        `Trang ${currentPage} / ${totalPages}`;

    const firstButton = document.getElementById('btnFirstPage');
    const prevButton = document.getElementById('btnPrevPage');
    const nextButton = document.getElementById('btnNextPage');
    const lastButton = document.getElementById('btnLastPage');

    if (firstButton) {
        firstButton.disabled = currentPage <= 1;
    }

    if (prevButton) {
        prevButton.disabled = currentPage <= 1;
    }

    if (nextButton) {
        nextButton.disabled = currentPage >= totalPages;
    }

    if (lastButton) {
        lastButton.disabled = currentPage >= totalPages;
    }
}

/**
 * Khởi tạo pagination.
 *
 * Query trên textarea chỉ được đọc một lần khi khởi tạo.
 * Sau đó việc phân trang dùng biến sqlLastExecutedQuery.
 */
function initializeSqlPagination() {
    const editor = document.getElementById('sqlCommandInput');

    if (!sqlLastExecutedQuery && editor) {
        setSqlLastExecutedQuery(editor.value);
    }

    renderSqlPagination();
}
