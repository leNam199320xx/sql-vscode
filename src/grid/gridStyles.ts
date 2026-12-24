export function getGridStyles(): string {
    return `
        body {
            font-family: var(--vscode-font-family);
            font-size: var(--vscode-font-size);
            color: var(--vscode-foreground);
            background-color: var(--vscode-editor-background);
            margin: 0;
            padding: 16px;
        }
        .toolbar {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 10px;
            gap: 10px;
            flex-wrap: wrap;
        }
        .left-group, .right-group {
            display: flex;
            align-items: center;
            gap: 8px;
            flex-wrap: wrap;
        }
        .title { font-weight: bold; font-size: 14px; }
        .badge {
            font-size: 11px;
            padding: 2px 8px;
            border-radius: 10px;
            font-weight: 500;
        }
        .badge.cache { background-color: var(--vscode-badge-background); color: var(--vscode-badge-foreground); }
        .badge.live { background-color: #1e4620; color: #a3e635; }
        .badge.pk { background-color: #1e3a5f; color: #7dd3fc; }
        .badge.nopk { background-color: #5c3a10; color: #fdba74; }
        button {
            padding: 5px 10px;
            background-color: var(--vscode-button-background);
            color: var(--vscode-button-foreground);
            border: none;
            cursor: pointer;
            font-size: 12px;
            border-radius: 2px;
        }
        button:hover { background-color: var(--vscode-button-hoverBackground); }
        .btn-create { background-color: #2563eb; color: #fff; }
        .btn-create:hover { background-color: #1d4ed8; }
        .btn-save {
            background-color: #16a34a;
            color: #ffffff;
            font-weight: 600;
            display: none;
        }
        .btn-save:hover { background-color: #15803d; }
        .icon-btn {
            padding: 2px 5px;
            background: transparent;
            font-size: 13px;
        }
        .icon-btn:hover { background-color: var(--vscode-toolbar-hoverBackground); }
        .icon-btn.danger:hover { background-color: rgba(239, 68, 68, 0.25); }
        .search-box {
            padding: 5px 10px;
            width: 200px;
            background-color: var(--vscode-input-background);
            color: var(--vscode-input-foreground);
            border: 1px solid var(--vscode-input-border);
            outline: none;
        }
        .hint {
            font-size: 11px;
            color: var(--vscode-descriptionForeground);
            margin-bottom: 8px;
        }
        .table-container {
            width: 100%;
            max-height: calc(100vh - 225px);
            overflow: auto;
            border: 1px solid var(--vscode-panel-border);
        }
        table { width: 100%; border-collapse: collapse; white-space: nowrap; }
        th, td {
            padding: 6px 10px;
            text-align: left;
            border-bottom: 1px solid var(--vscode-panel-border);
            border-right: 1px solid var(--vscode-panel-border);
        }
        th {
            position: sticky;
            top: 0;
            background-color: var(--vscode-editorGroupHeader-tabsBackground);
            font-weight: 600;
            z-index: 2;
        }
        .action-col {
            position: sticky;
            left: 0;
            background-color: var(--vscode-editor-background);
            z-index: 1;
            text-align: center;
            width: 65px;
        }
        th.action-col {
            background-color: var(--vscode-editorGroupHeader-tabsBackground);
            z-index: 3;
        }
        tr:hover td { background-color: var(--vscode-list-hoverBackground); }
        .null-val { color: var(--vscode-descriptionForeground); font-style: italic; }
        .getdate-val { color: #38bdf8; font-weight: 600; }
        .pk-cell { opacity: 0.75; cursor: not-allowed; }
        .editable-cell { cursor: cell; }
        td.modified {
            background-color: rgba(234, 179, 8, 0.22) !important;
            outline: 1px solid #eab308;
        }
        tr.new-row td { background-color: rgba(37, 99, 235, 0.16) !important; }
        tr.deleted-row td {
            background-color: rgba(239, 68, 68, 0.22) !important;
            text-decoration: line-through;
            opacity: 0.7;
        }
        .editor-wrapper {
            display: flex;
            flex-direction: column;
            gap: 4px;
            min-width: 150px;
        }
        .cell-editor {
            width: 100%;
            box-sizing: border-box;
            background-color: var(--vscode-input-background);
            color: var(--vscode-input-foreground);
            border: 1px solid var(--vscode-focusBorder);
            padding: 3px 5px;
            font-family: inherit;
            font-size: inherit;
        }
        .quick-actions { display: flex; gap: 4px; }
        .quick-btn {
            padding: 2px 6px;
            font-size: 10px;
            background-color: var(--vscode-badge-background);
            color: var(--vscode-badge-foreground);
            border-radius: 3px;
        }
        .quick-btn:hover { opacity: 0.85; }
        /* Toast Notification nổi bên trong Webview */
        .toast-container {
            position: fixed;
            top: 16px;
            right: 16px;
            z-index: 9999;
            display: flex;
            flex-direction: column;
            gap: 8px;
            pointer-events: none;
        }
        .toast {
            padding: 10px 16px;
            border-radius: 4px;
            font-size: 12px;
            font-weight: 500;
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
            display: flex;
            align-items: center;
            gap: 8px;
            opacity: 0;
            transform: translateY(-10px);
            transition: opacity 0.25s ease, transform 0.25s ease;
            max-width: 380px;
            word-break: break-word;
        }
        .toast.show {
            opacity: 1;
            transform: translateY(0);
        }
        .toast.success {
            background-color: #166534;
            color: #dcfce7;
            border-left: 4px solid #22c55e;
        }
        .toast.error {
            background-color: #991b1b;
            color: #fee2e2;
            border-left: 4px solid #ef4444;
        }
        .toast.info {
            background-color: #1e3a8a;
            color: #dbeafe;
            border-left: 4px solid #3b82f6;
        }
                    /* Vùng nhập SQL Command có Syntax Highlight */
        .sql-editor-box {
            margin-bottom: 10px;
            border: 1px solid var(--vscode-panel-border);
            background-color: var(--vscode-input-background);
            border-radius: 3px;
        }
        .sql-editor-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 4px 10px;
            background-color: var(--vscode-editorGroupHeader-tabsBackground);
            border-bottom: 1px solid var(--vscode-panel-border);
            font-size: 11px;
        }
        .sql-highlight-wrapper {
            position: relative;
            width: 100%;
            height: 82px;
            overflow: hidden;
        }
        .sql-backdrop, .sql-textarea {
            position: absolute;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            margin: 0;
            padding: 8px 10px;
            border: none;
            box-sizing: border-box;
            font-family: var(--vscode-editor-font-family, Consolas, 'Courier New', monospace);
            font-size: 13px;
            line-height: 1.45;
            white-space: pre-wrap;
            word-wrap: break-word;
            overflow: auto;
        }
        .sql-backdrop {
            z-index: 1;
            pointer-events: none;
            color: var(--vscode-editor-foreground);
        }
        .sql-textarea {
            z-index: 2;
            background: transparent;
            color: transparent;
            caret-color: var(--vscode-editorCursor-foreground, #ffffff);
            resize: none;
            outline: none;
        }
        .sql-textarea::selection {
            background: rgba(56, 189, 248, 0.3);
        }
        /* Màu định nghĩa cho các nhóm từ khóa SQL */
        .kw-clause { color: #569cd6; font-weight: bold; }   /* SELECT, FROM, WHERE, UPDATE... */
        .kw-func   { color: #dcdcaa; }                      /* GETDATE, COUNT, SUM, ISNULL... */
        .kw-op     { color: #c586c0; font-weight: bold; }   /* AND, OR, IN, LIKE, JOIN, NULL... */
        .kw-str    { color: #ce9178; }                      /* 'chuỗi ký tự' */
        .kw-num    { color: #b5cea8; }                      /* 123, 45.6 */
        .kw-cmt    { color: #6a9955; font-style: italic; }  /* -- comment */
                /* Dropdown Autocomplete cho SQL Editor */
        .sql-editor-box {
            position: relative; /* Làm gốc tọa độ cho danh sách gợi ý */
        }
        .autocomplete-list {
            position: absolute;
            top: 100%;
            left: 10px;
            z-index: 1000;
            width: 340px;
            max-height: 200px;
            overflow-y: auto;
            background-color: var(--vscode-editorSuggestWidget-background, #252526);
            border: 1px solid var(--vscode-editorSuggestWidget-border, #454545);
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
            display: none;
            font-family: var(--vscode-editor-font-family, Consolas, monospace);
            font-size: 12px;
        }
        .autocomplete-item {
            padding: 5px 10px;
            cursor: pointer;
            display: flex;
            justify-content: space-between;
            align-items: center;
            color: var(--vscode-editorSuggestWidget-foreground, #cccccc);
        }
        .autocomplete-item:hover, .autocomplete-item.active {
            background-color: var(--vscode-editorSuggestWidget-selectedBackground, #04395e);
            color: #ffffff;
        }
        .ac-type {
            font-size: 10px;
            opacity: 0.75;
            padding: 1px 5px;
            border-radius: 3px;
            background: rgba(255, 255, 255, 0.1);
        }
            
        /* Thanh công cụ sinh câu lệnh SQL cho dòng / nhóm dòng */
        .sql-gen-bar {
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 6px 10px;
            margin-bottom: 8px;
            background-color: var(--vscode-editorGroupHeader-tabsBackground);
            border: 1px solid var(--vscode-panel-border);
            border-radius: 3px;
            font-size: 12px;
            flex-wrap: wrap;
        }
        .sql-gen-bar button {
            padding: 3px 8px;
            font-size: 11px;
            background-color: var(--vscode-button-secondaryBackground, #3a3d41);
            color: var(--vscode-button-secondaryForeground, #ffffff);
        }
        .sql-gen-bar button:hover {
            background-color: var(--vscode-button-secondaryHoverBackground, #45494e);
        }
        .chk-col {
            width: 30px;
            text-align: center;
        }
        tr.selected-row td {
            background-color: rgba(56, 189, 248, 0.14) !important;
        }

    `;
}
