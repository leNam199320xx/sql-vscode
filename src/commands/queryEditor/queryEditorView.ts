
import * as vscode from 'vscode';

import { getWebviewContent } from '../../gridView';

import type {
    PaginatedQueryResult,
    QueryResultSet
} from '../../sqlService';

export interface QueryEditorViewOptions {
    panel: vscode.WebviewPanel;
    extensionUri: vscode.Uri;
    dbLabel: string;
    tableNames: string[];
}

export interface RenderQueryViewOptions {
    titleSuffix: string;
    resultRows?: any[];
    queryText: string;
    detectedTable?: string;
    detectedPks?: string[];
    detectedSchemas?: any[];
    pagination?: PaginatedQueryResult;
    resultSets?: QueryResultSet[];
}

export class QueryEditorView {
    private readonly panel: vscode.WebviewPanel;
    private readonly extensionUri: vscode.Uri;
    private readonly dbLabel: string;
    private readonly tableNames: string[];

    constructor(options: QueryEditorViewOptions) {
        this.panel = options.panel;
        this.extensionUri = options.extensionUri;
        this.dbLabel = options.dbLabel;
        this.tableNames = options.tableNames;
    }

    render(options: RenderQueryViewOptions): void {
        const {
            titleSuffix,
            resultRows = [],
            queryText,
            detectedTable = 'dbo.TenBang',
            detectedPks = [],
            detectedSchemas = [],
            pagination,
            resultSets
        } = options;

        const queryCanEdit =
            resultSets?.length === 1 &&
            resultSets[0].canEdit === true;

        this.panel.webview.html = getWebviewContent(
            this.panel.webview,
            this.extensionUri,
            `${this.dbLabel} - ${titleSuffix}`,
            resultRows,
            false,
            Date.now(),
            detectedPks,
            detectedSchemas,
            queryText,
            !queryCanEdit,
            this.tableNames,
            detectedTable,
            pagination,
            resultSets,
            'query'
        );
    }

    renderEmpty(queryText: string): void {
        this.render({
            titleSuffix: 'SQL Query',
            resultRows: [],
            queryText
        });
    }
}
