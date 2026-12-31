import * as vscode from 'vscode';
import * as fs from 'fs/promises';
import * as path from 'path';
import { getActiveProject } from '../projects/projectService.js';
import { loadConfigsFromFile } from '../database/configService.js';
import { getConnectionKey } from '../database/connectionPool.js';
import { getVisualEtlWorkflow, saveVisualEtlWorkflow, validateVisualEtlWorkflow } from './visualEtlService.js';
import { executeVisualEtlWorkflow } from './executionEngine.js';
import type { VisualEtlWorkflow } from './types.js';

const openPanels = new Map<string, vscode.WebviewPanel>();

function getPanelKey(manifestPath: string, workflowId: string): string {
    return path.resolve(manifestPath) + '::' + workflowId;
}

async function renderDesignerHtml(context: vscode.ExtensionContext, webview: vscode.Webview): Promise<string> {
    const htmlPath = path.join(context.extensionPath, 'wwwroot', 'visualEtlDesigner.html');
    let html = await fs.readFile(htmlPath, 'utf8');
    const cssUri = webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'wwwroot', 'css', 'visualEtlDesigner.css'));
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'wwwroot', 'js', 'visualEtlDesigner.js'));
    const csp = "default-src 'none'; style-src " + webview.cspSource + "; script-src " + webview.cspSource + ";";
    html = html.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="' + csp + '"><link rel="stylesheet" href="' + cssUri.toString() + '">');
    html = html.replace('<script src="visualEtlDesigner.js"></script>', '<script src="' + scriptUri.toString() + '"></script>');
    return html;
}

function getDesignerResources(project: NonNullable<Awaited<ReturnType<typeof getActiveProject>>>) {
    return project.manifest.tables
        .filter(resource => resource.objectType === 'table')
        .map(resource => ({
            id: resource.id,
            table: resource.table,
            connectionKey: resource.connectionKey,
            connectionName: resource.connectionName,
            schema: resource.table.includes('.') ? resource.table.split('.').slice(-2, -1)[0] : ''
        }));
}

function getDesignerConnections(project: NonNullable<Awaited<ReturnType<typeof getActiveProject>>>) {
    const configs = loadConfigsFromFile();
    const references = [...project.manifest.connections].sort((left, right) =>
        left.connectionKey === project.manifest.defaultConnectionKey ? -1 : right.connectionKey === project.manifest.defaultConnectionKey ? 1 : 0
    );
    return references.map(reference => {
        const config = configs.find(item => getConnectionKey(item) === reference.connectionKey);
        return config ? {
            connectionKey: reference.connectionKey,
            name: reference.name,
            provider: config.provider ?? 'mssql',
            database: config.database ?? ''
        } : undefined;
    }).filter((item): item is NonNullable<typeof item> => Boolean(item));
}

function getReplaceTargets(workflow: VisualEtlWorkflow): string[] {
    return workflow.nodes.filter((node): node is Extract<VisualEtlWorkflow['nodes'][number], { type: 'destination' }> =>
        node.type === 'destination' && node.config.writeMode === 'replace'
    ).map(node => (node.config.schema ? node.config.schema + '.' : '') + (node.config.table || node.name));
}

export async function openVisualEtlDesigner(context: vscode.ExtensionContext, workflowId: string): Promise<void> {
    const project = await getActiveProject();
    if (!project) throw new Error('Hãy mở một Project trước.');
    const key = getPanelKey(project.manifestPath, workflowId);
    const existing = openPanels.get(key);
    if (existing) {
        existing.reveal(vscode.ViewColumn.Active);
        return;
    }

    const { workflow } = await getVisualEtlWorkflow(workflowId);
    const panel = vscode.window.createWebviewPanel(
        'sqlVisualEtlDesigner',
        'Visual ETL: ' + workflow.name,
        vscode.ViewColumn.Active,
        {
            enableScripts: true,
            retainContextWhenHidden: true,
            localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'wwwroot')]
        }
    );
    openPanels.set(key, panel);
    context.subscriptions.push(panel);
    panel.onDidDispose(() => openPanels.delete(key));
    panel.webview.onDidReceiveMessage(async (message: { command?: string; workflow?: VisualEtlWorkflow }) => {
        try {
            if (message.command === 'ready') {
                const currentProject = await getActiveProject();
                if (!currentProject || path.resolve(currentProject.manifestPath) !== path.resolve(project.manifestPath)) {
                    throw new Error('Project hiện tại đã thay đổi. Hãy đóng Designer và mở lại Workflow.');
                }
                const current = (await getVisualEtlWorkflow(workflowId)).workflow;
                await panel.webview.postMessage({
                    command: 'init',
                    workflow: current,
                    resources: getDesignerResources(currentProject),
                    connections: getDesignerConnections(currentProject)
                });
                return;
            }
            const workflowPayload = message.workflow;
            if (!workflowPayload || workflowPayload.id !== workflowId) {
                throw new Error('Workflow payload không hợp lệ.');
            }
            if (message.command === 'save') {
                await saveVisualEtlWorkflow(workflowPayload);
                await vscode.commands.executeCommand('sql-table-reader.refreshProjects');
                await panel.webview.postMessage({ command: 'saved' });
                return;
            }
            if (message.command === 'validate') {
                const issues = await validateVisualEtlWorkflow(workflowPayload);
                await panel.webview.postMessage({ command: 'validation', issues });
                return;
            }
            if (message.command === 'openJson') {
                const current = await getVisualEtlWorkflow(workflowId);
                await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(current.filePath));
                return;
            }
            if (message.command === 'run') {
                const issues = await validateVisualEtlWorkflow(workflowPayload);
                await panel.webview.postMessage({ command: 'validation', issues });
                if (issues.length) return;
                const replaceTargets = getReplaceTargets(workflowPayload);
                if (replaceTargets.length) {
                    const answer = await vscode.window.showWarningMessage(
                        'Replace sẽ xóa toàn bộ dữ liệu hiện có trong bảng đích trước khi nạp lại:\n' +
                        replaceTargets.map(target => '• ' + target).join('\n') +
                        '\n\nBạn có chắc chắn muốn tiếp tục?',
                        { modal: true },
                        'Xóa và nạp lại'
                    );
                    if (answer !== 'Xóa và nạp lại') return;
                }
                await saveVisualEtlWorkflow(workflowPayload);
                await vscode.commands.executeCommand('sql-table-reader.refreshProjects');
                await panel.webview.postMessage({ command: 'saved' });
                const result = await vscode.window.withProgress(
                    { location: vscode.ProgressLocation.Notification, title: 'Visual ETL: ' + workflowPayload.name, cancellable: true },
                    (_progress, token) => executeVisualEtlWorkflow(workflowPayload, { triggeredBy: 'manual', cancellationToken: token })
                );
                await panel.webview.postMessage({ command: 'runResult', result });
                return;
            }
        } catch (error) {
            const text = error instanceof Error ? error.message : String(error);
            await panel.webview.postMessage({ command: 'error', message: text });
            vscode.window.showErrorMessage(text);
        }
    });
    panel.webview.html = await renderDesignerHtml(context, panel.webview);
}
