
/**
 * SQL Editor UI
 *
 * Phụ thuộc:
 * - sqlLexer.js
 * - sqlFormatter.js
 * - sqlHighlighter.js
 * - sqlAutocomplete.js
 * - sqlEditorActions.js
 */

let sqlEditorUIInitialized = false;
let sqlCommandHistory = [];
let sqlCommandHistoryIndex = -1;
try { sqlCommandHistory = JSON.parse(localStorage.getItem('sqlCommandHistory') || '[]'); } catch (e) { sqlCommandHistory = []; }

function getSqlEditorUIElement() {
    return document.getElementById('sqlCommandInput');
}

function saveSqlEditorState() {
    const editor = getSqlEditorUIElement();

    if (!editor) return;

    window.sqlEditorState = {
        value: editor.value,
        selectionStart: editor.selectionStart,
        selectionEnd: editor.selectionEnd,
        scrollTop: editor.scrollTop,
        scrollLeft: editor.scrollLeft
    };
}

function restoreSqlEditorState() {
    const editor = getSqlEditorUIElement();
    const state = window.sqlEditorState;

    if (!editor || !state) return;

    editor.value = state.value;

    editor.setSelectionRange(
        state.selectionStart,
        state.selectionEnd
    );

    editor.scrollTop = state.scrollTop;
    editor.scrollLeft = state.scrollLeft;

    if (typeof syncSqlHighlight === 'function') {
        syncSqlHighlight();
    }
}

function isAutocompleteOpen() {
    return (
        typeof isSqlAutocompleteVisible === 'function' &&
        isSqlAutocompleteVisible()
    );
}

/**
 * Format SQL selection hoặc toàn bộ SQL.
 */
function formatSqlEditor() {
    const editor = getSqlEditorUIElement();

    if (!editor) return;

    if (typeof formatSqlText !== 'function') {
        console.error('SQL Formatter chưa được nạp.');
        return;
    }

    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    const hasSelection = start !== end;

    const source = hasSelection
        ? editor.value.substring(start, end)
        : editor.value;

    if (!source.trim()) return;

    const formatted = formatSqlText(source);

    if (formatted === source) return;

    const scrollTop = editor.scrollTop;
    const scrollLeft = editor.scrollLeft;

    if (hasSelection) {
        editor.setRangeText(
            formatted,
            start,
            end,
            'select'
        );
    } else {
        editor.value = formatted;

        editor.setSelectionRange(
            Math.min(start, formatted.length),
            Math.min(end, formatted.length)
        );
    }

    editor.dispatchEvent(
        new Event('input', { bubbles: true })
    );

    editor.scrollTop = scrollTop;
    editor.scrollLeft = scrollLeft;

    if (typeof hideAutocomplete === 'function') {
        hideAutocomplete();
    }

    saveSqlEditorState();
}

/**
 * Lưu một lệnh SQL vào lịch sử.
 */
function pushSqlCommandHistory(query) {
    if (!query || !query.trim()) return;
    const trimmed = query.trim();
    if (sqlCommandHistory[sqlCommandHistory.length - 1] !== trimmed) {
        sqlCommandHistory.push(trimmed);
        if (sqlCommandHistory.length > 100) sqlCommandHistory.shift();
        try { localStorage.setItem('sqlCommandHistory', JSON.stringify(sqlCommandHistory)); } catch (e) {}
    }
    sqlCommandHistoryIndex = sqlCommandHistory.length;
}

/**
 * Điều hướng lịch sử lệnh SQL bằng Alt+↑/↓.
 */
function navigateSqlCommandHistory(direction) {
    const editor = getSqlEditorUIElement();
    if (!editor || sqlCommandHistory.length === 0) return;
    if (sqlCommandHistoryIndex < 0) sqlCommandHistoryIndex = sqlCommandHistory.length;
    sqlCommandHistoryIndex = Math.max(0, Math.min(sqlCommandHistory.length, sqlCommandHistoryIndex + direction));
    const value = sqlCommandHistory[sqlCommandHistoryIndex];
    if (value !== undefined) {
        editor.value = value;
        editor.setSelectionRange(value.length, value.length);
        if (typeof syncSqlHighlight === 'function') syncSqlHighlight();
        saveSqlEditorState();
    }
}
function saveSqlFile() {
    const editor = getSqlEditorUIElement();
    if (!editor || !editor.value.trim()) return;

    if (
        typeof vscode === 'undefined' ||
        !vscode ||
        typeof vscode.postMessage !== 'function'
    ) {
        console.error('VS Code API is not available.');
        return;
    }

    vscode.postMessage({
        command: 'saveSqlFile',
        sql: editor.value
    });
}

function handleSqlEditorKeydown(event) {
    const editor = getSqlEditorUIElement();

    if (!editor) return;

    const isMac = /Mac|iPhone|iPad|iPod/i.test(
        navigator.platform || ''
    );

    const modifier = isMac
        ? event.metaKey
        : event.ctrlKey;

    // Ctrl/Command + Shift + F: Format SQL.
    if (
        modifier &&
        event.shiftKey &&
        event.key.toLowerCase() === 'f'
    ) {
        event.preventDefault();
        formatSqlEditor();
        return;
    }

    // Ctrl/Command + S: Save SQL to a .sql file.
    if (modifier && event.key.toLowerCase() === 's') {
        event.preventDefault();
        saveSqlFile();
        return;
    }

    // Ctrl/Command + Enter: Execute SQL.
    if (modifier && event.key === 'Enter') {
        event.preventDefault();
        const editor = getSqlEditorUIElement();
        if (editor) pushSqlCommandHistory(editor.value);
        if (typeof executeSelectedSql === 'function') {
            executeSelectedSql();
        }
        return;
    }

    // Ctrl/Command + Space: Autocomplete.
    if (modifier && (event.code === 'Space' || event.key === ' ')) {
        event.preventDefault();

        if (typeof triggerAutocomplete === 'function') {
            triggerAutocomplete(true);
        }

        return;
    }

    // Ctrl/Command + /: Toggle comment.
    if (
        modifier &&
        (event.key === '/' || event.code === 'Slash')
    ) {
        event.preventDefault();

        if (typeof toggleSqlComment === 'function') {
            toggleSqlComment();
        }

        return;
    }

    // Alt + ArrowUp/ArrowDown: lịch sử lệnh SQL.
    if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        event.preventDefault();
        navigateSqlCommandHistory(event.key === 'ArrowUp' ? -1 : 1);
        return;
    }
    if (event.key === 'Escape') {
        if (typeof hideAutocomplete === 'function') {
            hideAutocomplete();
        }

        return;
    }

    // Autocomplete navigation.
    if (isAutocompleteOpen()) {
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            moveAutocompleteSelection(1);
            return;
        }

        if (event.key === 'ArrowUp') {
            event.preventDefault();
            moveAutocompleteSelection(-1);
            return;
        }

        if (
            event.key === 'Tab' ||
            event.key === 'Enter'
        ) {
            event.preventDefault();

            if (typeof applyAutocomplete === 'function') {
                applyAutocomplete();
            }

            return;
        }
    }

    // Tab: Indent / Outdent.
    if (event.key === 'Tab') {
        event.preventDefault();

        if (event.shiftKey) {
            if (typeof outdentSqlSelection === 'function') {
                outdentSqlSelection();
            }
        } else {
            if (typeof indentSqlSelection === 'function') {
                indentSqlSelection();
            }
        }

        return;
    }

    // Enter: Smart newline.
    if (event.key === 'Enter') {
        event.preventDefault();

        if (typeof insertSqlSmartNewline === 'function') {
            insertSqlSmartNewline();
        }

        return;
    }
}

function handleSqlEditorInput() {
    if (typeof syncSqlHighlight === 'function') {
        syncSqlHighlight();
    }

    saveSqlEditorState();
}

function handleSqlEditorSelectionChange() {
    saveSqlEditorState();
}

function handleSqlEditorScroll() {
    if (typeof syncSqlScroll === 'function') {
        syncSqlScroll();
    }

    saveSqlEditorState();
}

function handleSqlEditorBlur() {
    setTimeout(() => {
        if (typeof hideAutocomplete === 'function') {
            hideAutocomplete();
        }
    }, 150);
}

function initializeSqlEditorUI() {
    if (sqlEditorUIInitialized) return;

    const editor = getSqlEditorUIElement();

    if (!editor) return;

    editor.addEventListener(
        'keydown',
        handleSqlEditorKeydown
    );

    editor.addEventListener(
        'input',
        handleSqlEditorInput
    );

    editor.addEventListener(
        'click',
        handleSqlEditorSelectionChange
    );

    editor.addEventListener(
        'keyup',
        handleSqlEditorSelectionChange
    );

    editor.addEventListener(
        'select',
        handleSqlEditorSelectionChange
    );

    editor.addEventListener(
        'scroll',
        handleSqlEditorScroll
    );

    editor.addEventListener(
        'blur',
        handleSqlEditorBlur
    );

    sqlEditorUIInitialized = true;

    if (typeof syncSqlHighlight === 'function') {
        syncSqlHighlight();
    }

    saveSqlEditorState();
}

if (document.readyState === 'loading') {
    document.addEventListener(
        'DOMContentLoaded',
        initializeSqlEditorUI,
        { once: true }
    );
} else {
    initializeSqlEditorUI();
}
