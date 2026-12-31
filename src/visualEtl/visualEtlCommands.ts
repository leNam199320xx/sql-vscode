import * as vscode from 'vscode';
import { createVisualEtlWorkflow, deleteVisualEtlWorkflow, getVisualEtlWorkflow, listVisualEtlWorkflows, renameVisualEtlWorkflow, validateVisualEtlWorkflow } from './visualEtlService.js';
import { getVisualEtlRunDetails, listVisualEtlRuns } from './executionLogService.js';
import { executeVisualEtlWorkflow } from './executionEngine.js';
import { openVisualEtlDesigner } from './visualEtlDesignerPanel.js';
import type { VisualEtlDestinationNode } from './types.js';
import { createVisualEtlSubworkflow, deleteVisualEtlSubworkflow, getVisualEtlSubworkflow, listVisualEtlSubworkflows, renameVisualEtlSubworkflow, validateVisualEtlSubworkflow } from './subworkflowService.js';

export function registerVisualEtlCommands(context: vscode.ExtensionContext, refresh: () => void): void {
    context.subscriptions.push(
        vscode.commands.registerCommand('sql-table-reader.createVisualEtlSubworkflow', async () => {
            try {
                const workflows = await listVisualEtlWorkflows();
                if (!workflows.length) { vscode.window.showInformationMessage('Hãy tạo một Workflow trước.'); return; }
                const picked = await vscode.window.showQuickPick(workflows.map(item => ({ label: item.name, description: item.id, value: item.id })), { placeHolder: 'Chọn Workflow làm bản mẫu Subworkflow' });
                if (!picked) return;
                const name = await vscode.window.showInputBox({ title: 'Create Subworkflow', prompt: 'Tên Subworkflow', validateInput: value => value.trim() ? undefined : 'Tên không được để trống.' });
                if (!name) return;
                const item = await createVisualEtlSubworkflow(picked.value, name);
                refresh();
                const action = await vscode.window.showInformationMessage('Đã tạo Subworkflow snapshot. Inputs/Outputs hiện là contract khai báo; execution binding sẽ được tích hợp ở bước tiếp theo.', 'Mở JSON');
                if (action === 'Mở JSON') {
                    const file = await getVisualEtlSubworkflow(item.id);
                    await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(file.filePath));
                }
            } catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.openVisualEtlSubworkflowJson', async (treeItem?: any) => {
            try {
                let id = treeItem?.payload?.id as string | undefined;
                if (!id) {
                    const items = await listVisualEtlSubworkflows();
                    const picked = await vscode.window.showQuickPick(items.map(item => ({ label: item.name, description: item.id, value: item.id })), { placeHolder: 'Chọn Subworkflow' });
                    id = picked?.value;
                }
                if (!id) return;
                const file = await getVisualEtlSubworkflow(id);
                await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(file.filePath));
            } catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.validateVisualEtlSubworkflow', async (treeItem?: any) => {
            try {
                let subworkflowId = treeItem?.payload?.id as string | undefined;
                if (!subworkflowId) {
                    const items = await listVisualEtlSubworkflows();
                    const picked = await vscode.window.showQuickPick(
                        items.map(item => ({ label: item.name, description: 'v' + item.version, value: item.id })),
                        { placeHolder: 'Chọn Subworkflow cần kiểm tra' }
                    );
                    subworkflowId = picked?.value;
                }
                if (!subworkflowId) return;
                const { subworkflow } = await getVisualEtlSubworkflow(subworkflowId);
                const issues = await validateVisualEtlSubworkflow(subworkflow);
                if (!issues.length) {
                    vscode.window.showInformationMessage('Subworkflow contract và Workflow snapshot hợp lệ về cấu trúc. Execution binding chưa được bật.');
                    return;
                }
                const rows = issues.map(issue => ({
                    label: '$(warning) ' + issue.message,
                    description: issue.portId || issue.nodeId || issue.code
                }));
                await vscode.window.showQuickPick(rows, {
                    title: 'Subworkflow validation: ' + issues.length + ' vấn đề'
                });
            } catch (error) {
                vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
            }
        }),
        vscode.commands.registerCommand('sql-table-reader.renameVisualEtlSubworkflow', async (treeItem?: any) => {
            const item = treeItem?.payload;
            if (!item?.id) return;
            const name = await vscode.window.showInputBox({ title: 'Rename Subworkflow', value: item.name, validateInput: value => value.trim() ? undefined : 'Tên không được để trống.' });
            if (!name) return;
            try { await renameVisualEtlSubworkflow(item.id, name); refresh(); }
            catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.deleteVisualEtlSubworkflow', async (treeItem?: any) => {
            const item = treeItem?.payload;
            if (!item?.id) return;
            const answer = await vscode.window.showWarningMessage('Xóa Subworkflow này?', { modal: true }, 'Xóa');
            if (answer !== 'Xóa') return;
            try { await deleteVisualEtlSubworkflow(item.id); refresh(); }
            catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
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
                    await openVisualEtlDesigner(context, workflow.id);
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
                await openVisualEtlDesigner(context, id);
            } catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.openVisualEtlWorkflowJson', async (workflowId?: string) => {
            try {
                let id = workflowId;
                if (!id) {
                    const workflows = await listVisualEtlWorkflows();
                    const picked = await vscode.window.showQuickPick(workflows.map(item => ({ label: item.name, description: item.id, value: item.id })), { placeHolder: 'Chọn Visual ETL Workflow để mở JSON' });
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
        vscode.commands.registerCommand('sql-table-reader.showVisualEtlRunHistory', async (treeItem?: any) => {
            try {
                let workflowId = treeItem?.payload?.id as string | undefined;
                if (!workflowId) {
                    const workflows = await listVisualEtlWorkflows();
                    const pickedWorkflow = await vscode.window.showQuickPick(
                        workflows.map(item => ({ label: item.name, description: item.id, value: item.id })),
                        { placeHolder: 'Chọn Workflow để xem lịch sử chạy' }
                    );
                    workflowId = pickedWorkflow?.value;
                }
                if (!workflowId) return;
                const runs = await listVisualEtlRuns(workflowId);
                if (!runs.length) { vscode.window.showInformationMessage('Workflow chưa có lịch sử chạy.'); return; }
                const pickedRun = await vscode.window.showQuickPick(runs.map(run => ({
                    label: `$(history) ${run.status.toUpperCase()} • ${new Date(run.startedAt).toLocaleString()}`,
                    description: `${run.durationMs ?? 0} ms • ${run.succeededNodeCount ?? 0} succeeded • ${run.failedNodeCount ?? 0} failed`,
                    detail: run.runId,
                    value: run.runId
                })), { placeHolder: 'Chọn Execution Run' });
                if (!pickedRun) return;
                const details = await getVisualEtlRunDetails(workflowId, pickedRun.value);
                const output = vscode.window.createOutputChannel('Visual ETL Execution Log');
                output.clear();
                output.appendLine(`Workflow: ${details.run.workflowName}`);
                output.appendLine(`Run ID: ${details.run.runId}`);
                output.appendLine(`Status: ${details.run.status}`);
                output.appendLine(`Started: ${details.run.startedAt}`);
                output.appendLine(`Finished: ${details.run.finishedAt ?? '—'}`);
                output.appendLine(`Duration: ${details.run.durationMs ?? '—'} ms`);
                output.appendLine('');
                output.appendLine('NODE SUMMARY');
                for (const node of details.nodes) {
                    output.appendLine(`[${node.status.toUpperCase()}] ${node.nodeName} (${node.nodeType}) • ${node.durationMs ?? '—'} ms • rows read: ${node.rowsRead ?? '—'} • rows written: ${node.rowsWritten ?? '—'}`);
                    if (node.errorMessage) output.appendLine(`  Error: ${node.errorMessage}`);
                }
                output.appendLine('');
                output.appendLine('EVENT TIMELINE');
                for (const event of details.events) {
                    const nodeLabel = event.nodeName ? ` • ${event.nodeName}` : '';
                    const metrics = event.rowsRead !== undefined || event.rowsWritten !== undefined
                        ? ` • read=${event.rowsRead ?? '-'} written=${event.rowsWritten ?? '-'}` : '';
                    output.appendLine(`[${event.timestamp}] [${event.level.toUpperCase()}] ${event.eventType}${nodeLabel}: ${event.message}${metrics}`);
                    if (event.details) output.appendLine(`  Details: ${JSON.stringify(event.details)}`);
                }
                output.show(true);
            } catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.runVisualEtlWorkflow', async (treeItem?: any) => {
            try {
                const workflow = treeItem?.payload?.id
                    ? (await getVisualEtlWorkflow(treeItem.payload.id)).workflow
                    : (await vscode.window.showQuickPick(
                        (await listVisualEtlWorkflows()).map(item => ({ label: item.name, description: item.id, value: item })),
                        { placeHolder: 'Chọn Workflow để chạy' }
                    ))?.value;
                if (!workflow) return;
                const replaceTargets = workflow.nodes
                    .filter((node): node is VisualEtlDestinationNode => node.type === 'destination' && node.config.writeMode === 'replace')
                    .map(node => (node.config.schema ? node.config.schema + '.' : '') + (node.config.table || node.name));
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
                const result = await vscode.window.withProgress(
                    { location: vscode.ProgressLocation.Notification, title: 'Visual ETL: ' + workflow.name, cancellable: true },
                    (_progress, token) => executeVisualEtlWorkflow(workflow, {
                        triggeredBy: 'manual',
                        cancellationToken: token
                    })
                );
                if (result.status === 'succeeded') {
                    vscode.window.showInformationMessage(
                        'Visual ETL hoàn tất: ' + result.rowsRead + ' rows đọc, ' + result.rowsWritten + ' rows ghi.'
                    );
                } else if (result.status === 'cancelled') {
                    vscode.window.showWarningMessage('Visual ETL đã được hủy.');
                }
            } catch (error) {
                vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
            }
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
