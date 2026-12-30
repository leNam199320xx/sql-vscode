import * as vscode from 'vscode';
import type { QueryMessageHandlerOptions } from './queryMessageHandlerTypes';
import { QueryMessageQueryActions } from './queryMessageQueryActions';
import { QueryMessageLabelActions } from './queryMessageLabelActions';
import { QueryMessageMetadataActions } from './queryMessageMetadataActions';

export type { QueryMessageHandlerOptions } from './queryMessageHandlerTypes';

export class QueryMessageHandler {
    private readonly panel: vscode.WebviewPanel;
    private readonly subscriptions: QueryMessageHandlerOptions['subscriptions'];
    private readonly queryActions: QueryMessageQueryActions;
    private readonly labelActions: QueryMessageLabelActions;
    private readonly metadataActions: QueryMessageMetadataActions;

    constructor(options: QueryMessageHandlerOptions) {
        this.panel = options.panel;
        this.subscriptions = options.subscriptions;
        this.queryActions = new QueryMessageQueryActions(options);
        this.labelActions = new QueryMessageLabelActions(options);
        this.metadataActions = new QueryMessageMetadataActions(options);
    }

    register(): vscode.Disposable {
        const disposable = this.panel.webview.onDidReceiveMessage(
            async (message: any) => {
                if (!message || typeof message !== 'object' || typeof message.command !== 'string') {
                    return;
                }

                const command = message.command as string;
                if (await this.queryActions.handle(command, message)) return;
                if (await this.labelActions.handle(command, message)) return;
                await this.metadataActions.handle(command, message);
            },
            undefined,
            this.subscriptions as vscode.Disposable[]
        );

        return disposable;
    }
}
