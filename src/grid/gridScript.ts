import { ColumnSchema } from '../sqlService';
import { getStateAndHelpersScript } from './scripts/stateAndHelpers';
import { getRowActionsScript } from './scripts/rowActions';
import { getCellEditorScript } from './scripts/cellEditor';
import { getToolbarActionsScript } from './scripts/toolbarActions';
import { getSqlEditorScript } from './scripts/sqlEditor';
import { getSqlGeneratorScript } from './scripts/sqlGenerator';

export function getGridScript(
    rows: any[],
    columns: string[],
    schemaMap: Record<string, ColumnSchema>,
    pkSet: Set<string>,
    tableNames: string[] = [],
    tableName: string = ''
): string {
    return [
        getStateAndHelpersScript(rows, columns, schemaMap, pkSet),
        getRowActionsScript(),
        getCellEditorScript(),
        getToolbarActionsScript(),
        getSqlEditorScript(tableNames),
        getSqlGeneratorScript(tableName)
    ].join('\n;\n');
}
