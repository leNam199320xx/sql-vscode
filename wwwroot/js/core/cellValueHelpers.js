/**
 * Escape HTML để tránh đưa dữ liệu trực tiếp vào markup.
 */
function escapeHtmlClient(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function getRawCellText(value) {
    if (value === null || value === undefined) {
        return 'NULL';
    }

    if (value instanceof Date) {
        return value.toISOString();
    }

    if (typeof value === 'object') {
        return JSON.stringify(value) ?? String(value);
    }

    return String(value);
}

function getColumnDisplayName(columnName) {
    const column = displayLabels?.columns?.[columnName.toLowerCase()];
    const label = column?.label;

    return label && label !== columnName
        ? `${label} (${columnName})`
        : columnName;
}

function getCellDisplayText(columnName, value) {
    const rawText = getRawCellText(value);

    if (value === null || value === undefined) {
        return rawText;
    }

    const column =
        displayLabels?.columns?.[columnName.toLowerCase()];
    const configuredOption = column?.options?.find(
        option => String(option.value) === rawText
    );
    if (configuredOption) {
        return `${configuredOption.label} (${rawText})`;
    }

    const virtualLabel = column?.resolvedValues?.[rawText];
    const mappedLabel =
        virtualLabel !== undefined
            ? virtualLabel
            : (column?.values?.[rawText] ?? displayLabels?.globalValues?.[rawText]);

    return mappedLabel !== undefined
        ? (mappedLabel === rawText
            ? rawText
            : `${mappedLabel} (${rawText})`)
        : rawText;
}

function getCellRawValue(cell) {
    if (!cell?.dataset?.col) {
        return undefined;
    }

    if (cell.dataset.newRow !== undefined) {
        const newIndex = Number.parseInt(cell.dataset.newRow, 10);
        return newRows[newIndex]?.[cell.dataset.col];
    }

    const rowIndex = Number.parseInt(
        cell.dataset.row ?? cell.closest('tr')?.dataset?.rowIndex,
        10
    );
    if (!Number.isInteger(rowIndex)) {
        return undefined;
    }

    const edits = pendingEdits[rowIndex];
    return Object.prototype.hasOwnProperty.call(
        edits || {},
        cell.dataset.col
    )
        ? edits[cell.dataset.col]
        : originalRows[rowIndex]?.[cell.dataset.col];
}

function openVirtualJoin(button) {
    const table = button?.dataset?.table;
    const database = button?.dataset?.database || '';
    const targetConnection = button?.dataset?.targetConnection || '';
    const column = button?.dataset?.column;
    const value = button?.dataset?.value;

    if (!table || !column || value === undefined) {
        return;
    }

    vscode.postMessage({
        command: 'openVirtualJoin',
        database,
        targetConnection,
        table,
        column,
        value
    });
}

function setCellDisplayContent(element, columnName, value) {
    const rawValue = getRawCellText(value);
    const column =
        displayLabels?.columns?.[columnName.toLowerCase()];
    const found =
        value !== null &&
        value !== undefined &&
        column?.virtualJoin &&
        Object.prototype.hasOwnProperty.call(
            column.resolvedValues || {},
            rawValue
        );

    if (!found) {
        element.textContent = getCellDisplayText(columnName, value);
        return;
    }

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'virtual-join-link';
    button.dataset.table = column.virtualJoin.table;
    button.dataset.database = column.virtualJoin.database || '';
    button.dataset.targetConnection = column.virtualJoin.targetConnection || '';
    button.dataset.column = column.virtualJoin.column || 'Id';
    button.dataset.value = rawValue;
    button.title = `Mở ${column.virtualJoin.table} theo giá trị này`;
    button.textContent = getCellDisplayText(columnName, value);
    button.addEventListener('click', event => {
        event.stopPropagation();
        openVirtualJoin(button);
    });
    element.replaceChildren(button);
}
