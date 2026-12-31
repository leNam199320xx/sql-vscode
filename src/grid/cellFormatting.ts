import { ResolvedDisplayLabels } from '../database/displayLabels';
import { escapeHtml } from './htmlEscaping';

/**
 * Chuyển giá trị SQL thành nội dung hiển thị trong Grid.
 */
export function formatResultCell(
    value: any,
    columnName?: string,
    displayLabels?: ResolvedDisplayLabels
): string {
    let rawValue: string;

    if (value === null || value === undefined) {
        return 'NULL';
    }

    if (value instanceof Date) {
        rawValue = value.toISOString();
    } else if (typeof value === 'object') {
        rawValue = JSON.stringify(value) ?? String(value);
    } else {
        rawValue = String(value);
    }

    const column = columnName
        ? displayLabels?.columns[columnName.toLowerCase()]
        : undefined;
    const configuredOption = column?.options?.find(
        option => String(option.value) === rawValue
    );
    if (configuredOption) {
        return `${configuredOption.label} (${rawValue})`;
    }

    const virtualValue =
        column?.resolvedValues?.[rawValue];
    const mappedValue =
        virtualValue !== undefined
            ? virtualValue
            : (column?.values?.[rawValue] ?? displayLabels?.globalValues?.[rawValue]);

    return mappedValue !== undefined
        ? (mappedValue === rawValue
            ? rawValue
            : `${mappedValue} (${rawValue})`)
        : rawValue;
}

export function formatResultCellHtml(
    value: any,
    columnName: string,
    displayLabels?: ResolvedDisplayLabels
): string {
    const text = formatResultCell(value, columnName, displayLabels);
    const rawValue =
        value === null || value === undefined
            ? 'NULL'
            : formatResultCell(value);
    const column = displayLabels?.columns[columnName.toLowerCase()];
    const join = column?.virtualJoin;

    if (
        !join ||
        value === null ||
        value === undefined ||
        !Object.prototype.hasOwnProperty.call(
            column.resolvedValues ?? {},
            rawValue
        )
    ) {
        return escapeHtml(text);
    }

    return `<button
        type="button"
        class="virtual-join-link"
        data-table="${escapeHtml(join.table)}"
        data-database="${escapeHtml(join.database ?? '')}"
        data-target-connection="${escapeHtml(join.targetConnection ?? '')}"
        data-column="${escapeHtml(join.column ?? 'Id')}"
        data-value="${escapeHtml(rawValue)}"
        onclick="openVirtualJoin(this)"
        title="Mở ${escapeHtml(join.table)} theo giá trị này"
    >${escapeHtml(text)}</button>`;
}

export function formatColumnName(
    columnName: string,
    displayLabels?: ResolvedDisplayLabels
): string {
    const label = displayLabels?.columns[columnName.toLowerCase()]?.label;
    return label && label !== columnName
        ? `${label} (${columnName})`
        : columnName;
}
