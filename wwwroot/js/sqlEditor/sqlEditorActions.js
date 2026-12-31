
/**
 * SQL Editor Actions
 *
 * Phụ thuộc:
 * - #sqlCommandInput
 * - vscode
 * - syncSqlHighlight()
 *
 * Các chức năng:
 * - Tab / Shift + Tab
 * - Smart Enter
 * - Toggle comment
 * - Execute selected SQL
 */

const SQL_EDITOR_INDENT = '    ';

/**
 * Lấy SQL editor.
 */
function getSqlActionsEditor() {
    return document.getElementById('sqlCommandInput');
}

/**
 * Thay thế vùng text và cập nhật cursor.
 */
function replaceSqlEditorRange(
    editor,
    start,
    end,
    replacement,
    cursorPosition
) {
    const text = editor.value;

    editor.value =
        text.slice(0, start) +
        replacement +
        text.slice(end);

    const position =
        typeof cursorPosition === 'number'
            ? cursorPosition
            : start + replacement.length;

    editor.focus();

    editor.setSelectionRange(
        position,
        position
    );

    if (typeof syncSqlHighlight === 'function') {
        syncSqlHighlight();
    }
}

/**
 * Tab: thêm indent.
 *
 * Nếu đang chọn nhiều dòng, thụt lề toàn bộ.
 */
function indentSqlSelection() {
    const editor = getSqlActionsEditor();

    if (!editor) {
        return;
    }

    const start = editor.selectionStart;
    const end = editor.selectionEnd;

    const text = editor.value;

    // Không chọn text: chèn indent tại cursor.
    if (start === end) {
        replaceSqlEditorRange(
            editor,
            start,
            end,
            SQL_EDITOR_INDENT,
            start + SQL_EDITOR_INDENT.length
        );

        return;
    }

    const lineStart = text.lastIndexOf('\n', start - 1) + 1;

    let lineEnd = text.indexOf('\n', end);

    if (lineEnd === -1) {
        lineEnd = text.length;
    }

    const selectedText = text.slice(
        lineStart,
        lineEnd
    );

    const lines = selectedText.split('\n');

    const updatedText = lines
        .map(line => SQL_EDITOR_INDENT + line)
        .join('\n');

    const updatedSelectionStart =
        start + SQL_EDITOR_INDENT.length;

    const updatedSelectionEnd =
        end + (SQL_EDITOR_INDENT.length * lines.length);

    editor.value =
        text.slice(0, lineStart) +
        updatedText +
        text.slice(lineEnd);

    editor.focus();

    editor.setSelectionRange(
        updatedSelectionStart,
        updatedSelectionEnd
    );

    if (typeof syncSqlHighlight === 'function') {
        syncSqlHighlight();
    }
}

/**
 * Shift + Tab: giảm indent.
 */
function outdentSqlSelection() {
    const editor = getSqlActionsEditor();

    if (!editor) {
        return;
    }

    const text = editor.value;
    const start = editor.selectionStart;
    const end = editor.selectionEnd;

    const lineStart = text.lastIndexOf('\n', start - 1) + 1;

    let lineEnd = text.indexOf('\n', end);

    if (lineEnd === -1) {
        lineEnd = text.length;
    }

    const selectedText = text.slice(
        lineStart,
        lineEnd
    );

    const lines = selectedText.split('\n');

    let removedBeforeStart = 0;
    let removedTotal = 0;

    const updatedLines = lines.map((line, index) => {
        const match = line.match(/^( {1,4}|\t)/);

        if (!match) {
            return line;
        }

        const removedLength = match[0].length;

        removedTotal += removedLength;

        if (index === 0) {
            removedBeforeStart = Math.min(
                removedLength,
                Math.max(0, start - lineStart)
            );
        }

        return line.slice(removedLength);
    });

    const updatedText = updatedLines.join('\n');

    editor.value =
        text.slice(0, lineStart) +
        updatedText +
        text.slice(lineEnd);

    editor.focus();

    editor.setSelectionRange(
        Math.max(lineStart, start - removedBeforeStart),
        Math.max(
            lineStart,
            end - Math.min(
                removedTotal,
                end - lineStart
            )
        )
    );

    if (typeof syncSqlHighlight === 'function') {
        syncSqlHighlight();
    }
}

/**
 * Xác định indent của dòng hiện tại.
 */
function getSqlCurrentLineIndent(text, cursor) {
    const lineStart = text.lastIndexOf('\n', cursor - 1) + 1;

    const line = text.slice(
        lineStart,
        cursor
    );

    const match = line.match(/^[ \t]*/);

    return match ? match[0] : '';
}

/**
 * Smart Enter.
 *
 * Tự giữ indent và tăng indent sau:
 * BEGIN, THEN, ELSE.
 *
 * Giảm indent trước END.
 */
function insertSqlSmartNewline() {
    const editor = getSqlActionsEditor();

    if (!editor) {
        return;
    }

    const start = editor.selectionStart;
    const end = editor.selectionEnd;

    const text = editor.value;

    const lineStart = text.lastIndexOf('\n', start - 1) + 1;

    const currentLine = text.slice(
        lineStart,
        start
    );

    let indent = getSqlCurrentLineIndent(
        text,
        start
    );

    const trimmed = currentLine.trim();

    if (/^(END|ELSE|WHEN)\b/i.test(trimmed)) {
        indent = indent.slice(
            0,
            Math.max(0, indent.length - SQL_EDITOR_INDENT.length)
        );
    }

    let nextIndent = indent;

    if (/\b(BEGIN|THEN|ELSE|CASE)\s*$/i.test(trimmed)) {
        nextIndent += SQL_EDITOR_INDENT;
    }

    const replacement =
        '\n' + nextIndent;

    replaceSqlEditorRange(
        editor,
        start,
        end,
        replacement,
        start + replacement.length
    );
}

/**
 * Bật/tắt comment cho các dòng được chọn.
 */
function toggleSqlComment() {
    const editor = getSqlActionsEditor();

    if (!editor) {
        return;
    }

    const text = editor.value;

    const start = editor.selectionStart;
    const end = editor.selectionEnd;

    const lineStart = text.lastIndexOf('\n', start - 1) + 1;

    let lineEnd = text.indexOf('\n', end);

    if (lineEnd === -1) {
        lineEnd = text.length;
    }

    const selectedText = text.slice(
        lineStart,
        lineEnd
    );

    const lines = selectedText.split('\n');

    const nonEmptyLines = lines.filter(
        line => line.trim().length > 0
    );

    if (!nonEmptyLines.length) {
        return;
    }

    const shouldUncomment = nonEmptyLines.every(
        line => /^\s*--/.test(line)
    );

    const updatedLines = lines.map(line => {
        if (!line.trim()) {
            return line;
        }

        if (shouldUncomment) {
            return line.replace(
                /^(\s*)-- ?/,
                '$1'
            );
        }

        return line.replace(
            /^(\s*)/,
            '$1-- '
        );
    });

    const updatedText = updatedLines.join('\n');

    editor.value =
        text.slice(0, lineStart) +
        updatedText +
        text.slice(lineEnd);

    const delta =
        updatedText.length - selectedText.length;

    editor.focus();

    editor.setSelectionRange(
        start,
        Math.max(start, end + delta)
    );

    if (typeof syncSqlHighlight === 'function') {
        syncSqlHighlight();
    }
}

/**
 * Lấy câu SQL cần chạy.
 *
 * Ưu tiên selection.
 * Không có selection thì chạy toàn bộ editor.
 */
function getSqlExecutionText() {
    const editor = getSqlActionsEditor();

    if (!editor) {
        return '';
    }

    const start = editor.selectionStart;
    const end = editor.selectionEnd;

    if (start !== end) {
        return editor.value.slice(start, end).trim();
    }

    return editor.value.trim();
}

/**
 * Chạy SQL được chọn hoặc toàn bộ editor.
 *
 * Gửi cùng message format với chức năng run hiện tại.
 */
function executeSelectedSql(noCache = false) {
    const query = getSqlExecutionText();

    if (!query) {
        return;
    }

    if (
        typeof vscode === 'undefined' ||
        !vscode ||
        typeof vscode.postMessage !== 'function'
    ) {
        console.error(
            'VS Code API is not available.'
        );

        return;
    }

    vscode.postMessage({
        command: 'runCustomSql',
        query,
        noCache
    });
}


/** Create a schedule from the current SQL editor content. */
function addCurrentSqlToSchedule() {
    const editor = getSqlActionsEditor();
    const query = editor ? editor.value.trim() : '';
    if (!query) return;
    if (typeof vscode !== 'undefined' && vscode && typeof vscode.postMessage === 'function') {
        vscode.postMessage({ command: 'addSqlSchedule', query });
    }
}
