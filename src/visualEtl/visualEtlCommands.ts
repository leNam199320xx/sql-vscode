import * as vscode from 'vscode';
import { createVisualEtlWorkflow, deleteVisualEtlWorkflow, getVisualEtlWorkflow, listVisualEtlWorkflows, renameVisualEtlWorkflow, validateVisualEtlWorkflow } from './visualEtlService.js';

export function registerVisualEtlCommands(context: vscode.ExtensionContext, refresh: () => void): void {
    context.subscriptions.push(
        vscode.commands.registerCommand('sql-table-reader.createVisualEtlWorkflow', async () => {
            const name = await vscode.window.showInputBox({
                title: 'New Visual ETL Workflow',
                prompt: 'Tên workflow',
                placeHolder: 'Customer Data Pipeline',
                validateInput: value => value.trim() ? undefined : 'Tên workflow không được để trống.'
            });
            if (!name) return;
            try {
                const workflow = await createVisualEtlWorkflow(name);
                refresh();
                const result = await vscode.window.showInformationMessage('Đã tạo Visual ETL Workflow.', 'Mở Workflow');
                if (result === 'Mở Workflow') {
                    const { filePath } = await getVisualEtlWorkflow(workflow.id);
                    await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(filePath));
                }
            } catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.openVisualEtlWorkflow', async (workflowId?: string) => {
            try {
                let id = workflowId;
                if (!id) {
                    const workflows = await listVisualEtlWorkflows();
                    const picked = await vscode.window.showQuickPick(workflows.map(item => ({ label: item.name, description: item.id, value: item.id })), { placeHolder: 'Chọn Visual ETL Workflow' });
                    id = picked?.value;
                }
                if (!id) return;
                const { filePath } = await getVisualEtlWorkflow(id);
                await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(filePath));
            } catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.renameVisualEtlWorkflow', async (treeItem?: any) => {
            const workflow = treeItem?.payload;
            if (!workflow?.id) return;
            const name = await vscode.window.showInputBox({ title: 'Rename Visual ETL Workflow', value: workflow.name, validateInput: value => value.trim() ? undefined : 'Tên workflow không được để trống.' });
            if (!name) return;
            try { await renameVisualEtlWorkflow(workflow.id, name); refresh(); }
            catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.deleteVisualEtlWorkflow', async (treeItem?: any) => {
            const workflow = treeItem?.payload;
            if (!workflow?.id) return;
            const answer = await vscode.window.showWarningMessage('Xóa Visual ETL Workflow này?', { modal: true }, 'Xóa');
            if (answer !== 'Xóa') return;
            try { await deleteVisualEtlWorkflow(workflow.id); refresh(); }
            catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.validateVisualEtlWorkflow', async (treeItem?: any) => {
            try {
                const workflow = treeItem?.payload?.id
                    ? (await getVisualEtlWorkflow(treeItem.payload.id)).workflow
                    : (await vscode.window.showQuickPick((await listVisualEtlWorkflows()).map(item => ({ label: item.name, value: item })), { placeHolder: 'Chọn Workflow cần kiểm tra' }))?.value;
                if (!workflow) return;
                const issues = await validateVisualEtlWorkflow(workflow);
                if (!issues.length) {
                    vscode.window.showInformationMessage('Visual ETL Workflow hợp lệ về cấu trúc và resource tham chiếu.');
                    return;
                }
                const rows = issues.map(issue => ({ label: '$(warning) ' + issue.message, description: issue.nodeId ?? issue.edgeId ?? issue.code }));
                await vscode.window.showQuickPick(rows, { title: 'Workflow validation: ' + issues.length + ' vấn đề' });
            } catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        })
    );
}
