import * as vscode from 'vscode';

let resultsRoot: vscode.Uri | undefined;

export function initializeScheduleResultStore(context: vscode.ExtensionContext): void {
    resultsRoot = vscode.Uri.joinPath(context.globalStorageUri, 'schedule-results');
}

export async function saveScheduleResult(scheduleName: string, runId: string, payload: Record<string, unknown>): Promise<string> {
    if (!resultsRoot) throw new Error('Schedule result storage chưa được khởi tạo.');
    const safeName = scheduleName.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 80) || 'Schedule';
    const date = new Date().toISOString().slice(0, 10);
    const folder = vscode.Uri.joinPath(resultsRoot, safeName, date);
    await vscode.workspace.fs.createDirectory(folder);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = vscode.Uri.joinPath(folder, stamp + '_' + runId + '.json');
    await vscode.workspace.fs.writeFile(file, Buffer.from(JSON.stringify(payload, (_key, value) => typeof value === 'bigint' ? value.toString() : value, 2), 'utf8'));
    return file.fsPath;
}

export async function openScheduleResult(filePath: string): Promise<void> {
    if (!filePath) return;
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(filePath));
    await vscode.window.showTextDocument(document, { preview: false });
}