
/**
 * SQL Editor Entry
 *
 * Vai trò:
 * - Khởi tạo SQL Editor.
 * - Chạy SQL.
 * - Quản lý resizer.
 *
 * Phụ thuộc:
 * - sqlHighlighter.js
 * - sqlEditorActions.js
 * - sqlEditorUI.js
 * - sqlPagination.js
 * - stateAndHelpers.js
 *
 * Không quản lý trạng thái pagination tại đây.
 */

let sqlEditorInitialized = false;

/**
 * Lấy SQL textarea.
 */
function getSqlEditorElement() {
    return document.getElementById('sqlCommandInput');
}

/**
 * Chạy SQL.
 *
 * Nếu có selection thì chạy phần được chọn.
 * Nếu không có selection thì chạy toàn bộ editor.
 */
function runSqlCommand(noCache = false) {
    if (typeof executeSelectedSql === 'function') {
        executeSelectedSql(noCache);
        return;
    }

    const editor = getSqlEditorElement();

    if (!editor) {
        return;
    }

    const query = editor.value.trim();

    if (!query) {
        return;
    }

    if (
        typeof vscode !== 'undefined' &&
        vscode &&
        typeof vscode.postMessage === 'function'
    ) {
        vscode.postMessage({
            command: 'runCustomSql',
            query,
            noCache
        });
    }
}

/**
 * Gửi yêu cầu hủy truy vấn đang chạy đến Extension Host.
 */
function cancelSqlCommand() {
    if (
        typeof vscode !== 'undefined' &&
        vscode &&
        typeof vscode.postMessage === 'function'
    ) {
        vscode.postMessage({
            command: 'cancelQuery'
        });
    }
}

/**
 * Khởi tạo resizer.
 */
function initializeSqlEditorResizer() {
    const resizer = document.getElementById('sqlResizer');
    const wrapper = document.getElementById('sqlEditorWrapper');

    if (!resizer || !wrapper) {
        return;
    }

    if (resizer.dataset.sqlEditorInitialized === 'true') {
        return;
    }

    resizer.dataset.sqlEditorInitialized = 'true';

    let startY = 0;
    let startHeight = 0;
    let dragging = false;

    function onPointerMove(event) {
        if (!dragging) {
            return;
        }

        const delta = event.clientY - startY;

        const nextHeight = Math.max(
            100,
            Math.min(800, startHeight + delta)
        );

        wrapper.style.height = `${nextHeight}px`;

        if (typeof syncSqlHighlight === 'function') {
            syncSqlHighlight();
        }
    }

    function stopDragging() {
        if (!dragging) {
            return;
        }

        dragging = false;

        document.removeEventListener(
            'pointermove',
            onPointerMove
        );

        document.removeEventListener(
            'pointerup',
            stopDragging
        );

        document.removeEventListener(
            'pointercancel',
            stopDragging
        );

        document.body.style.cursor = '';
        document.body.style.userSelect = '';
    }

    resizer.addEventListener('pointerdown', event => {
        if (event.button !== 0) {
            return;
        }

        event.preventDefault();

        dragging = true;
        startY = event.clientY;
        startHeight = wrapper.getBoundingClientRect().height;

        document.body.style.cursor = 'row-resize';
        document.body.style.userSelect = 'none';

        document.addEventListener(
            'pointermove',
            onPointerMove
        );

        document.addEventListener(
            'pointerup',
            stopDragging
        );

        document.addEventListener(
            'pointercancel',
            stopDragging
        );
    });
}

/**
 * Khởi tạo SQL Editor.
 */
function initializeSqlEditor() {
    if (sqlEditorInitialized) {
        return;
    }

    const editor = getSqlEditorElement();

    if (!editor) {
        return;
    }

    if (typeof initializeSqlEditorUI === 'function') {
        initializeSqlEditorUI();
    }

    initializeSqlEditorResizer();

    if (typeof initializeSqlPagination === 'function') {
        initializeSqlPagination();
    }

    if (typeof syncSqlHighlight === 'function') {
        syncSqlHighlight();
    }

    sqlEditorInitialized = true;
}

/**
 * Khởi tạo khi DOM sẵn sàng.
 */
if (document.readyState === 'loading') {
    document.addEventListener(
        'DOMContentLoaded',
        initializeSqlEditor,
        { once: true }
    );
} else {
    initializeSqlEditor();
}
