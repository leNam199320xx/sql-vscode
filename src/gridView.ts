import { ColumnSchema } from './sqlService';
import { renderGridHtml } from './grid/gridHtml';

export function getWebviewContent(
    title: string,
    rows: any[],
    fromCache: boolean,
    timestamp: number,
    primaryKeys: string[] = [],
    schemas: ColumnSchema[] = [],
    currentQuery: string = '',
    isReadOnly: boolean = false,
    tableNames: string[] = [],
    tableName: string = ''
): string {
    return renderGridHtml(
        title,
        rows,
        fromCache,
        timestamp,
        primaryKeys,
        schemas,
        currentQuery,
        isReadOnly,
        tableNames,
        tableName
    );
}
