
import * as vscode from 'vscode';

import { getWebviewContent } from '../../gridView';

import type {
    PaginatedQueryResult,
    QueryResultSet
} from '../../sqlService';
import type { DisplayLabelDocument } from '../../database/displayLabels';

export interface QueryEditorViewOptions {
    panel: vscode.WebviewPanel;
    extensionUri: vscode.Uri;
    dbLabel: string;
    tableNames: string[];
    displayLabels: DisplayLabelDocument;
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
    displayLabels?: DisplayLabelDocument;
}

export class QueryEditorView {
    private readonly panel: vscode.WebviewPanel;
    private readonly extensionUri: vscode.Uri;
    private readonly dbLabel: string;
    private readonly tableNames: string[];
    private readonly displayLabels: DisplayLabelDocument;

    constructor(options: QueryEditorViewOptions) {
        this.panel = options.panel;
        this.extensionUri = options.extensionUri;
        this.dbLabel = options.dbLabel;
        this.tableNames = options.tableNames;
        this.displayLabels = options.displayLabels;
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
            resultSets,
            displayLabels = this.displayLabels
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
            'query',
            displayLabels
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
