import * as vscode from 'vscode';
import {
    initializeProjects,
    createProject,
    openProject,
    activateRecentProject,
    closeActiveProject,
    addTableResource,
    addSqlFileResource,
    addLegacyGroupToProject,
    removeTableResource,
    removeSqlFileResource,
    syncProjectTableResource,
    syncAllProjectTableResources,
    createProjectSqlFile,
    resolveSqlResourcePath,
    getRecentProjects
} from './projectService.js';
import { ProjectTreeProvider } from './projectTreeProvider.js';
import { getGroups } from '../database/tableGroups.js';

export function registerProjectManagement(context: vscode.ExtensionContext): void {
    initializeProjects(context);
    const provider = new ProjectTreeProvider();
    context.subscriptions.push(
        vscode.window.registerTreeDataProvider('sqlProjectsView', provider)
    );

    const refresh = () => provider.refresh();
    context.subscriptions.push(
        vscode.commands.registerCommand('sql-table-reader.createProject', async () => {
            const parents = await vscode.window.showOpenDialog({
                canSelectFiles: false, canSelectFolders: true, canSelectMany: false,
                openLabel: 'Chọn thư mục chứa Project'
            });
            if (!parents?.[0]) return;
            const name = await vscode.window.showInputBox({
                prompt: 'Tên Project',
                placeHolder: 'Sales Data Integration',
                ignoreFocusOut: true,
                validateInput: value => value.trim() ? undefined : 'Tên Project không được để trống'
            });
            if (!name) return;
            try {
                await createProject(parents[0].fsPath, name);
                refresh();
                vscode.window.showInformationMessage(`Đã tạo Project "${name.trim()}".`);
            } catch (error) {
                vscode.window.showErrorMessage(`Không thể tạo Project: ${error instanceof Error ? error.message : String(error)}`);
            }
        }),
        vscode.commands.registerCommand('sql-table-reader.openProject', async () => {
            const folders = await vscode.window.showOpenDialog({
                canSelectFiles: false, canSelectFolders: true, canSelectMany: false,
                openLabel: 'Mở Project'
            });
            if (!folders?.[0]) return;
            try {
                await openProject(folders[0].fsPath);
                refresh();
                vscode.window.showInformationMessage('Đã mở Project.');
            } catch (error) {
                vscode.window.showErrorMessage(`Không thể mở Project: ${error instanceof Error ? error.message : String(error)}`);
            }
        }),
        vscode.commands.registerCommand('sql-table-reader.openRecentProject', async (manifestPath?: string) => {
            if (!manifestPath) {
                const picked = await vscode.window.showQuickPick(
                    getRecentProjects().map(item => ({ label: item.name, description: item.manifestPath, path: item.manifestPath })),
                    { placeHolder: 'Chọn Project gần đây' }
                );
                manifestPath = picked?.path;
            }
            if (!manifestPath) return;
            try { await activateRecentProject(manifestPath); refresh(); }
            catch (error) { vscode.window.showErrorMessage(`Không thể mở Project: ${error instanceof Error ? error.message : String(error)}`); }
        }),
        vscode.commands.registerCommand('sql-table-reader.closeProject', async () => {
            await closeActiveProject();
            refresh();
        }),
        vscode.commands.registerCommand('sql-table-reader.refreshProjects', refresh),
        vscode.commands.registerCommand('sql-table-reader.syncProjectTableMetadata', async (treeItem?: any) => {
            const resource = treeItem?.payload;
            if (treeItem?.kind !== 'table' || !resource?.id) return;
            try {
                const updated = await vscode.window.withProgress({
                    location: vscode.ProgressLocation.Notification,
                    title: `Đồng bộ metadata: ${resource.table}`,
                    cancellable: false
                }, () => syncProjectTableResource(resource.id));
                refresh();
                const status = updated.metadata?.status;
                if (status === 'ok') {
                    vscode.window.showInformationMessage(`Đã đồng bộ metadata cho ${resource.table}.`);
                } else {
                    vscode.window.showWarningMessage(`Metadata ${resource.table}: ${updated.metadata?.message ?? status ?? 'Không xác định'}`);
                }
            } catch (error) {
                vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
            }
        }),
        vscode.commands.registerCommand('sql-table-reader.syncAllProjectMetadata', async () => {
            try {
                const result = await vscode.window.withProgress({
                    location: vscode.ProgressLocation.Notification,
                    title: 'Đang kiểm tra và đồng bộ metadata Project',
                    cancellable: false
                }, () => syncAllProjectTableResources());
                refresh();
                vscode.window.showInformationMessage(
                    `Metadata Project: ${result.ok}/${result.total} hợp lệ, ${result.missing} thiếu kết nối/đối tượng, ${result.errors} lỗi.`
                );
            } catch (error) {
                vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
            }
        }),
        vscode.commands.registerCommand('sql-table-reader.removeTableFromProject', async (treeItem?: any) => {
            const resource = treeItem?.payload;
            if (treeItem?.kind !== 'table' || !resource?.id) return;
            const answer = await vscode.window.showWarningMessage(
                `Bỏ "${resource.table}" khỏi Project? Bảng trong database sẽ không bị xóa.`,
                { modal: true }, 'Bỏ khỏi Project'
            );
            if (answer !== 'Bỏ khỏi Project') return;
            try {
                await removeTableResource(resource.id);
                refresh();
                vscode.window.showInformationMessage('Đã bỏ Table khỏi Project.');
            } catch (error) {
                vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
            }
        }),
        vscode.commands.registerCommand('sql-table-reader.removeSqlFileFromProject', async (treeItem?: any) => {
            const resource = treeItem?.payload;
            if (treeItem?.kind !== 'sqlFile' || !resource?.id) return;
            const answer = await vscode.window.showWarningMessage(
                `Bỏ "${resource.displayName}" khỏi Project?`,
                { modal: true }, 'Chỉ bỏ liên kết', 'Bỏ và xóa bản copy'
            );
            if (!answer) return;
            try {
                await removeSqlFileResource(resource.id, answer === 'Bỏ và xóa bản copy');
                refresh();
                vscode.window.showInformationMessage('Đã cập nhật SQL Scripts trong Project.');
            } catch (error) {
                vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
            }
        }),
        vscode.commands.registerCommand('sql-table-reader.addTableToProject', async (treeItem?: any) => {
            try {
                await addTableResource(treeItem);
                refresh();
                vscode.window.showInformationMessage('Đã thêm Table vào Project.');
            } catch (error) {
                vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
            }
        }),
        vscode.commands.registerCommand('sql-table-reader.addSqlFileToProject', async (treeItem?: any) => {
            const filePath = treeItem?.fullPath;
            if (!filePath || treeItem?.isDirectory || !/\.sql$/i.test(filePath)) return;
            const choice = await vscode.window.showQuickPick([
                { label: 'Copy vào Project', description: 'Project tự chứa file SQL, thuận tiện chia sẻ Git', copy: true },
                { label: 'Link file hiện tại', description: 'Không sao chép; Project tham chiếu đường dẫn hiện tại', copy: false }
            ], { placeHolder: 'Chọn cách thêm SQL Script' });
            if (!choice) return;
            try {
                await addSqlFileResource(filePath, choice.copy);
                refresh();
                vscode.window.showInformationMessage('Đã thêm SQL Script vào Project.');
            } catch (error) {
                vscode.window.showErrorMessage(`Không thể thêm SQL Script: ${error instanceof Error ? error.message : String(error)}`);
            }
        }),
        vscode.commands.registerCommand('sql-table-reader.createProjectSqlFile', async () => {
            const name = await vscode.window.showInputBox({
                prompt: 'Tên SQL Script mới trong Project',
                placeHolder: 'report.sql',
                validateInput: value => value.trim() ? undefined : 'Tên file không được để trống'
            });
            if (!name) return;
            try {
                const resource = await createProjectSqlFile(name);
                refresh();
                const active = await (await import('./projectService.js')).getActiveProject();
                if (!active) return;
                const document = await vscode.workspace.openTextDocument(
                    vscode.Uri.file(resolveSqlResourcePath(active.manifestPath, resource))
                );
                await vscode.window.showTextDocument(document);
            } catch (error) {
                vscode.window.showErrorMessage(`Không thể tạo SQL Script: ${error instanceof Error ? error.message : String(error)}`);
            }
        }),
        vscode.commands.registerCommand('sql-table-reader.runProjectSqlFile', async (treeItem?: any) => {
            const resource = treeItem?.payload;
            if (treeItem?.kind !== 'sqlFile' || !resource?.id) return;
            try {
                const active = await (await import('./projectService.js')).getActiveProject();
                if (!active) throw new Error('Không có Project đang mở.');
                const filePath = resolveSqlResourcePath(active.manifestPath, resource);
                await vscode.commands.executeCommand('sql-table-reader.runSqlFileNow', vscode.Uri.file(filePath));
            } catch (error) {
                vscode.window.showErrorMessage(`Không thể chạy SQL Script: ${error instanceof Error ? error.message : String(error)}`);
            }
        }),
        vscode.commands.registerCommand('sql-table-reader.addLegacyGroupToProject', async () => {
            const groups = Object.keys(getGroups());
            if (!groups.length) {
                vscode.window.showInformationMessage('Chưa có Business Group cũ để thêm vào Project.');
                return;
            }
            const picked = await vscode.window.showQuickPick(groups, { placeHolder: 'Chọn nhóm nghiệp vụ hiện có' });
            if (!picked) return;
            try {
                await addLegacyGroupToProject(picked);
                refresh();
                vscode.window.showInformationMessage(`Đã liên kết nhóm "${picked}" với Project.`);
            } catch (error) {
                vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
            }
        })
    );
}
