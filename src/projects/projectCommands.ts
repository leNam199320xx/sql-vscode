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
    createProjectBusinessGroup,
    addProjectResourceToBusinessGroup,
    renameProjectBusinessGroup,
    moveProjectBusinessGroupMember,
    setProjectDocumentationOverview,
    setProjectResourceDocumentation,
    removeTableResource,
    removeSqlFileResource,
    syncProjectTableResource,
    syncAllProjectTableResources,
    createProjectSqlFile,
    createProjectSqlFolder,
    renameProjectSqlResource,
    renameProjectSqlFolder,
    moveProjectSqlResource,
    moveProjectSqlFolder,
    removeProjectSqlFolder,
    setProjectDefaultConnection,
    addProjectConnection,
    replaceProjectConnection,
    removeProjectConnection,
    setProjectDefaultSchema,
    setProjectSqlExecutionOptions,
    resolveSqlResourcePath,
    getRecentProjects,
    getActiveProject,
    exportActiveProjectZip,
    importProjectZip,
    validateActiveProjectPortability
} from './projectService.js';
import { ProjectTreeProvider } from './projectTreeProvider.js';
import { getGroups } from '../database/tableGroups.js';
import { loadConfigsFromFile } from '../database/configService.js';
import { getConnectionKey } from '../database/connectionPool.js';
import { openCustomQueryEditor } from '../commands/queryEditorPanel.js';
import { registerVisualEtlCommands } from '../visualEtl/visualEtlCommands.js';

export function registerProjectManagement(context: vscode.ExtensionContext): void {
    initializeProjects(context);
    const provider = new ProjectTreeProvider();
    context.subscriptions.push(
        vscode.window.registerTreeDataProvider('sqlProjectsView', provider)
    );

    const refresh = () => provider.refresh();
    registerVisualEtlCommands(context, refresh);
    context.subscriptions.push(

        vscode.commands.registerCommand('sql-table-reader.exportProjectZip', async () => {
            const target=await vscode.window.showSaveDialog({defaultUri:vscode.Uri.file('project.zip'),filters:{'ZIP archive':['zip']},saveLabel:'Export Project'});
            if(!target)return;
            try{const result=await exportActiveProjectZip(target.fsPath);vscode.window.showInformationMessage('Đã export '+result.fileCount+' file; '+result.omittedLinks+' linked SQL file không được đóng gói.');}
            catch(error){vscode.window.showErrorMessage(error instanceof Error?error.message:String(error));}
        }),
        vscode.commands.registerCommand('sql-table-reader.importProjectZip', async () => {
            const files=await vscode.window.showOpenDialog({canSelectFiles:true,canSelectFolders:false,canSelectMany:false,filters:{'ZIP archive':['zip']},openLabel:'Chọn Project ZIP'});if(!files?.[0])return;
            const parents=await vscode.window.showOpenDialog({canSelectFiles:false,canSelectFolders:true,canSelectMany:false,openLabel:'Chọn nơi lưu Project'});if(!parents?.[0])return;
            const name=await vscode.window.showInputBox({prompt:'Tên thư mục Project sau khi import',value:'ImportedProject',validateInput:v=>v.trim()?undefined:'Tên Project không được để trống'});if(!name)return;
            try{const folder=vscode.Uri.joinPath(parents[0],name.trim()).fsPath;const result=await importProjectZip(files[0].fsPath,folder);refresh();vscode.window.showInformationMessage('Đã import Project: '+result);}
            catch(error){vscode.window.showErrorMessage(error instanceof Error?error.message:String(error));}
        }),
        vscode.commands.registerCommand('sql-table-reader.validateProjectPortability', async () => {
            try{const issues=await validateActiveProjectPortability();if(!issues.length){vscode.window.showInformationMessage('Không phát hiện tài nguyên thiếu trong Project.');return;}
                const rows=issues.map(issue=>({label:'$(warning) '+issue.resource,description:issue.message,detail:issue.kind}));
                await vscode.window.showQuickPick(rows,{title:'Project validation: '+issues.length+' vấn đề',placeHolder:'Tài nguyên cần kiểm tra'});
            }catch(error){vscode.window.showErrorMessage(error instanceof Error?error.message:String(error));}
        }),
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
        vscode.commands.registerCommand('sql-table-reader.editProjectDocumentation', async () => {
            const active = await getActiveProject();
            if (!active) {
                vscode.window.showWarningMessage('Hãy mở một Project trước.');
                return;
            }
            const current = active.manifest.documentation?.overview ?? '';
            const overview = await vscode.window.showInputBox({
                title: `Project Documentation • ${active.manifest.name}`,
                prompt: 'Mô tả mục tiêu, phạm vi và quy tắc nghiệp vụ của Project',
                value: current,
                placeHolder: 'Ví dụ: Đồng bộ dữ liệu bán hàng từ hệ thống nguồn...'
            });
            if (overview === undefined) return;
            try {
                await setProjectDocumentationOverview(overview);
                refresh();
                vscode.window.showInformationMessage('Đã cập nhật Project Documentation.');
            } catch (error) {
                vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
            }
        }),
        vscode.commands.registerCommand('sql-table-reader.editProjectResourceDocumentation', async (treeItem?: any) => {
            const resource = treeItem?.payload;
            if (treeItem?.kind !== 'table' && treeItem?.kind !== 'sqlFile' && treeItem?.kind !== 'documentation') return;
            if (!resource?.id) return;
            const active = await getActiveProject();
            if (!active) return;
            const current = active.manifest.documentation?.resources?.[resource.id];
            const resourceLabel = 'table' in resource ? resource.table : resource.displayName;
            const description = await vscode.window.showInputBox({
                title: `Resource Documentation • ${resourceLabel}`,
                prompt: 'Mô tả nghiệp vụ ngắn gọn',
                value: current?.description ?? '',
                placeHolder: 'Dữ liệu khách hàng đang hoạt động...'
            });
            if (description === undefined) return;
            const notes = await vscode.window.showInputBox({
                title: 'Ghi chú kỹ thuật / nghiệp vụ',
                prompt: 'Ghi chú thêm (có thể để trống)',
                value: current?.notes ?? ''
            });
            if (notes === undefined) return;
            const tagsText = await vscode.window.showInputBox({
                title: 'Tags',
                prompt: 'Nhập tags, phân tách bằng dấu phẩy',
                value: current?.tags?.join(', ') ?? ''
            });
            if (tagsText === undefined) return;
            try {
                await setProjectResourceDocumentation(resource.id, {
                    description,
                    notes,
                    tags: tagsText.split(',')
                });
                refresh();
                vscode.window.showInformationMessage('Đã cập nhật tài liệu cho Resource.');
            } catch (error) {
                vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
            }
        }),
        vscode.commands.registerCommand('sql-table-reader.renameProjectBusinessGroup', async (treeItem?: any) => {
            const oldName = String(treeItem?.payload ?? '');
            if (treeItem?.kind !== 'legacyGroup' || !oldName) return;
            const newName = await vscode.window.showInputBox({
                prompt: 'Tên mới cho Business Group',
                value: oldName,
                validateInput: value => value.trim() ? undefined : 'Tên nhóm không được để trống'
            });
            if (newName === undefined) return;
            try {
                await renameProjectBusinessGroup(oldName, newName);
                refresh();
                vscode.window.showInformationMessage(`Đã đổi tên nhóm "${oldName}" thành "${newName.trim()}".`);
            } catch (error) {
                vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
            }
        }),
        vscode.commands.registerCommand('sql-table-reader.moveProjectBusinessGroupMember', async (treeItem?: any) => {
            const sourceGroup = String(treeItem?.groupName ?? '');
            const member = treeItem?.groupMember;
            if (treeItem?.kind !== 'table' && treeItem?.kind !== 'sqlFile') return;
            if (!sourceGroup || !member) return;
            const available = Object.keys(getGroups()).filter(name => name !== sourceGroup);
            if (!available.length) {
                vscode.window.showInformationMessage('Chưa có nhóm đích. Hãy tạo thêm Business Group trước.');
                return;
            }
            const picked = await vscode.window.showQuickPick(available.map(name => ({ label: name, value: name })), {
                placeHolder: 'Chuyển thành viên sang Business Group'
            });
            if (!picked) return;
            try {
                await moveProjectBusinessGroupMember(sourceGroup, picked.value, member);
                refresh();
                vscode.window.showInformationMessage(`Đã chuyển tài nguyên sang nhóm "${picked.value}".`);
            } catch (error) {
                vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
            }
        }),
        vscode.commands.registerCommand('sql-table-reader.browseProjectResourceCatalog', async () => {
            const active = await getActiveProject();
            if (!active) {
                vscode.window.showWarningMessage('Hãy mở một Project trước.');
                return;
            }
            const items = [
                ...active.manifest.tables.map(resource => ({
                    label: `$(database) ${resource.table}`,
                    description: `${resource.objectType} • ${resource.connectionName}`,
                    detail: `ID: ${resource.id} • ${resource.metadata?.status ?? 'Not synced'}`,
                    resourceType: 'table' as const,
                    resource
                })),
                ...active.manifest.sqlFiles.map(resource => ({
                    label: `$(file-code) ${resource.displayName}`,
                    description: `${resource.mode === 'copy' ? 'Project copy' : 'Linked file'} • ${resource.path}`,
                    detail: `ID: ${resource.id}`,
                    resourceType: 'sqlFile' as const,
                    resource
                }))
            ];
            if (!items.length) {
                vscode.window.showInformationMessage('Resource Catalog đang trống. Hãy thêm Table hoặc SQL Script vào Project.');
                return;
            }
            const picked = await vscode.window.showQuickPick(items, {
                title: `Resource Catalog • ${active.manifest.name}`,
                placeHolder: 'Tìm Table, View, Procedure hoặc SQL Script...',
                matchOnDescription: true,
                matchOnDetail: true
            });
            if (!picked) return;
            if (picked.resourceType === 'table') {
                const config = loadConfigsFromFile().find(candidate => getConnectionKey(candidate) === picked.resource.connectionKey);
                if (!config) {
                    vscode.window.showWarningMessage(`Không tìm thấy Connection: ${picked.resource.connectionName}`);
                    return;
                }
                await vscode.commands.executeCommand('sql-table-reader.openTableFromTree', config, picked.resource.table);
            } else {
                const target = resolveSqlResourcePath(active.manifestPath, picked.resource);
                await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(target));
            }
        }),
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
        vscode.commands.registerCommand('sql-table-reader.createProjectSqlFolder', async (treeItem?: any) => {
            const parent = treeItem?.kind === 'sqlFolder' ? String(treeItem.payload) : 'resources/sql';
            const name = await vscode.window.showInputBox({ prompt: 'Tên thư mục SQL mới', placeHolder: 'Reports' });
            if (!name) return;
            try { await createProjectSqlFolder(name, parent); refresh(); }
            catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.renameProjectSqlResource', async (treeItem?: any) => {
            if (treeItem?.kind !== 'sqlFile' || !treeItem.payload?.id) return;
            const name = await vscode.window.showInputBox({ prompt: 'Tên SQL Script mới', value: treeItem.payload.displayName });
            if (!name) return;
            try { await renameProjectSqlResource(treeItem.payload.id, name); refresh(); }
            catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.renameProjectSqlFolder', async (treeItem?: any) => {
            if (treeItem?.kind !== 'sqlFolder') return;
            const name = await vscode.window.showInputBox({ prompt: 'Tên thư mục mới', value: String(treeItem.payload).split('/').pop() });
            if (!name) return;
            try { await renameProjectSqlFolder(String(treeItem.payload), name); refresh(); }
            catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.moveProjectSqlResource', async (treeItem?: any) => {
            if (treeItem?.kind !== 'sqlFile' || !treeItem.payload?.id) return;
            const destination = await vscode.window.showInputBox({ prompt: 'Đường dẫn thư mục đích tương đối trong Project', value: 'resources/sql', placeHolder: 'resources/sql/Reports' });
            if (!destination) return;
            try { await moveProjectSqlResource(treeItem.payload.id, destination); refresh(); }
            catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.moveProjectSqlFolder', async (treeItem?: any) => {
            if (treeItem?.kind !== 'sqlFolder') return;
            const destination = await vscode.window.showInputBox({ prompt: 'Đường dẫn thư mục đích tương đối trong Project', value: 'resources/sql', placeHolder: 'resources/sql/Archive' });
            if (!destination) return;
            try { await moveProjectSqlFolder(String(treeItem.payload), destination); refresh(); }
            catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.removeProjectSqlFolder', async (treeItem?: any) => {
            if (treeItem?.kind !== 'sqlFolder') return;
            const answer = await vscode.window.showWarningMessage(`Xóa thư mục SQL "${String(treeItem.payload)}" và các file copy bên trong?`, { modal: true }, 'Xóa thư mục');
            if (answer !== 'Xóa thư mục') return;
            try { const count = await removeProjectSqlFolder(String(treeItem.payload)); refresh(); vscode.window.showInformationMessage(`Đã xóa thư mục và bỏ ${count} resource khỏi Project.`); }
            catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.createProjectSqlFile', async (treeItem?: any) => {
            const name = await vscode.window.showInputBox({
                prompt: 'Tên SQL Script mới trong Project',
                placeHolder: 'report.sql',
                validateInput: value => value.trim() ? undefined : 'Tên file không được để trống'
            });
            if (!name) return;
            try {
                const parent = treeItem?.kind === 'sqlFolder' ? String(treeItem.payload) : 'resources/sql';
                const resource = await createProjectSqlFile(name, parent);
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
        vscode.commands.registerCommand('sql-table-reader.setProjectDefaultConnection', async () => {
            const configs = loadConfigsFromFile();
            if (!configs.length) { vscode.window.showWarningMessage('Chưa có Connection trong VS Code Settings.'); return; }
            const active = await (await import('./projectService.js')).getActiveProject();
            if (!active) { vscode.window.showWarningMessage('Hãy mở một Project trước.'); return; }
            const picked = await vscode.window.showQuickPick(configs.map(config => ({
                label: config.name || config.database || config.server,
                description: `${config.server} • ${config.database}`,
                detail: getConnectionKey(config) === active.manifest.defaultConnectionKey ? 'Connection mặc định hiện tại' : undefined,
                config
            })), { placeHolder: 'Chọn Connection mặc định cho Project' });
            if (!picked) return;
            try { await setProjectDefaultConnection(picked.config); refresh(); vscode.window.showInformationMessage(`Đã đặt Connection mặc định: ${picked.label}`); }
            catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.addProjectConnection', async () => {
            const active = await (await import('./projectService.js')).getActiveProject();
            if (!active) { vscode.window.showWarningMessage('Hãy mở một Project trước.'); return; }
            const configs = loadConfigsFromFile();
            const available = configs.filter(config => !active.manifest.connections.some(ref => ref.connectionKey === getConnectionKey(config)));
            const picked = await vscode.window.showQuickPick(available.map(config => ({
                label: config.name || config.database || config.server,
                description: `${config.server} • ${config.database}`, config
            })), { placeHolder: 'Thêm Connection hiện có vào Project' });
            if (!picked) return;
            try { await addProjectConnection(picked.config); refresh(); vscode.window.showInformationMessage(`Đã thêm ${picked.label} vào Project.`); }
            catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.replaceProjectConnection', async () => {
            const active = await (await import('./projectService.js')).getActiveProject();
            if (!active) { vscode.window.showWarningMessage('Hãy mở một Project trước.'); return; }
            if (!active.manifest.connections.length) { vscode.window.showInformationMessage('Project chưa có Connection nào.'); return; }
            const old = await vscode.window.showQuickPick(active.manifest.connections.map(ref => ({
                label: ref.name, description: ref.connectionKey, key: ref.connectionKey
            })), { placeHolder: 'Chọn Connection cần thay thế' });
            if (!old) return;
            const configs = loadConfigsFromFile();
            const picked = await vscode.window.showQuickPick(configs.filter(config => getConnectionKey(config) !== old.key).map(config => ({
                label: config.name || config.database || config.server,
                description: `${config.server} • ${config.database}`, config
            })), { placeHolder: 'Chọn Connection thay thế cho toàn bộ Project resources' });
            if (!picked) return;
            const answer = await vscode.window.showWarningMessage(
                `Thay toàn bộ tham chiếu của "${old.label}" bằng "${picked.label}"? Cấu hình Connection gốc không bị thay đổi.`,
                { modal: true }, 'Thay thế'
            );
            if (answer !== 'Thay thế') return;
            try { await replaceProjectConnection(old.key, picked.config); refresh(); vscode.window.showInformationMessage('Đã thay thế Connection và cập nhật các tham chiếu trong Project. Hãy đồng bộ lại metadata Tables.'); }
            catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.removeProjectConnection', async () => {
            const active = await (await import('./projectService.js')).getActiveProject();
            if (!active) { vscode.window.showWarningMessage('Hãy mở một Project trước.'); return; }
            const picked = await vscode.window.showQuickPick(active.manifest.connections.map(ref => ({
                label: ref.name, description: ref.connectionKey, key: ref.connectionKey
            })), { placeHolder: 'Chọn Connection chỉ bỏ khỏi Project' });
            if (!picked) return;
            try { await removeProjectConnection(picked.key); refresh(); vscode.window.showInformationMessage(`Đã bỏ ${picked.label} khỏi Project.`); }
            catch (error) { vscode.window.showWarningMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.setProjectDefaultSchema', async () => {
            const active = await (await import('./projectService.js')).getActiveProject();
            if (!active) { vscode.window.showWarningMessage('Hãy mở một Project trước.'); return; }
            const schema = await vscode.window.showInputBox({ prompt: 'Schema mặc định cho SQL Scripts trong Project', value: active.manifest.defaultSchema || 'dbo', placeHolder: 'dbo' });
            if (schema === undefined) return;
            try { await setProjectDefaultSchema(schema); refresh(); vscode.window.showInformationMessage(`Đã đặt Schema mặc định: ${schema}`); }
            catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.configureProjectSqlExecution', async (treeItem?: any) => {
            const resource = treeItem?.payload;
            if (treeItem?.kind !== 'sqlFile' || !resource?.id) return;
            const active = await (await import('./projectService.js')).getActiveProject();
            if (!active) return;
            const configs = loadConfigsFromFile();
            if (!configs.length) { vscode.window.showWarningMessage('Chưa có Connection trong VS Code Settings.'); return; }
            const picked = await vscode.window.showQuickPick(configs.map(config => ({
                label: config.name || config.database || config.server,
                description: `${config.server} • ${config.database}`,
                config
            })), { placeHolder: 'Chọn Connection riêng cho SQL Script' });
            if (!picked) return;
            const schema = await vscode.window.showInputBox({ prompt: 'Schema cho SQL Script (để trống sẽ dùng Schema mặc định của Project)', value: resource.schema || '', placeHolder: active.manifest.defaultSchema || 'dbo' });
            if (schema === undefined) return;
            try { await setProjectSqlExecutionOptions(resource.id, picked.config, schema); refresh(); vscode.window.showInformationMessage(`Đã lưu cấu hình thực thi cho ${resource.displayName}.`); }
            catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.runProjectSqlFile', async (treeItem?: any) => {
            const resource = treeItem?.payload;
            if (treeItem?.kind !== 'sqlFile' || !resource?.id) return;
            try {
                const active = await (await import('./projectService.js')).getActiveProject();
                if (!active) throw new Error('Không có Project đang mở.');
                const configs = loadConfigsFromFile();
                if (!configs.length) throw new Error('Chưa có Connection trong VS Code Settings.');
                const preferredKey = resource.connectionKey || active.manifest.defaultConnectionKey;
                let selectedConfig = configs.find(config => getConnectionKey(config) === preferredKey);
                if (!selectedConfig) {
                    const picked = await vscode.window.showQuickPick(configs.map(config => ({
                        label: config.name || config.database || config.server,
                        description: `${config.server} • ${config.database}`, config
                    })), { placeHolder: preferredKey ? 'Connection đã cấu hình không còn tồn tại. Chọn Connection thay thế.' : 'Project chưa có Connection mặc định. Chọn Connection để chạy.' });
                    selectedConfig = picked?.config;
                }
                if (!selectedConfig) return;
                const filePath = resolveSqlResourcePath(active.manifestPath, resource);
                const document = await vscode.workspace.openTextDocument(vscode.Uri.file(filePath));
                let query = document.getText();
                if (!query.trim()) { vscode.window.showWarningMessage('SQL Script đang trống.'); return; }
                const schema = resource.schema || active.manifest.defaultSchema || 'dbo';
                query = query.replace(/\{\{schema\}\}/gi, schema);
                if (schema !== 'dbo' && !query.toLowerCase().includes(`${schema.toLowerCase()}.`)) query = `-- Schema ngữ cảnh: [${schema}]\\n${query}`;
                await openCustomQueryEditor(context, selectedConfig, query, true);
            } catch (error) {
                vscode.window.showErrorMessage(`Không thể chạy SQL Script: ${error instanceof Error ? error.message : String(error)}`);
            }
        }),

        vscode.commands.registerCommand('sql-table-reader.createProjectBusinessGroup', async () => {
            const name = await vscode.window.showInputBox({
                prompt: 'Tên nhóm nghiệp vụ mới',
                placeHolder: 'Sales Reporting',
                validateInput: value => value.trim() ? undefined : 'Tên nhóm không được để trống'
            });
            if (!name) return;
            try {
                await createProjectBusinessGroup(name);
                refresh();
                vscode.window.showInformationMessage(`Đã tạo/liên kết nhóm nghiệp vụ "${name.trim()}". Nhóm dùng chung với Database Explorer.`);
            } catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
        }),
        vscode.commands.registerCommand('sql-table-reader.addProjectResourceToBusinessGroup', async (treeItem?: any) => {
            const resource = treeItem?.payload;
            const resourceType = treeItem?.kind === 'table' ? 'table' : treeItem?.kind === 'sqlFile' ? 'sqlFile' : undefined;
            if (!resourceType || !resource?.id) return;
            const groups = Object.keys(getGroups());
            if (!groups.length) {
                const create = await vscode.window.showInformationMessage('Chưa có Business Group. Tạo nhóm mới?', 'Tạo nhóm');
                if (create !== 'Tạo nhóm') return;
                const name = await vscode.window.showInputBox({ prompt: 'Tên nhóm nghiệp vụ mới', validateInput: value => value.trim() ? undefined : 'Tên nhóm không được để trống' });
                if (!name) return;
                try {
                    await createProjectBusinessGroup(name);
                    const added = await addProjectResourceToBusinessGroup(name.trim(), resourceType, resource.id);
                    refresh();
                    vscode.window.showInformationMessage(added ? 'Đã tạo nhóm và thêm tài nguyên.' : 'Tài nguyên đã có trong nhóm.');
                } catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
                return;
            }
            const picked = await vscode.window.showQuickPick(
                [...groups.map(label => ({ label, value: label })), { label: '$(add) Tạo nhóm mới...', value: '__create__' }],
                { placeHolder: 'Chọn Business Group để thêm tài nguyên' }
            );
            if (!picked) return;
            let groupName = picked.value;
            if (groupName === '__create__') {
                const name = await vscode.window.showInputBox({ prompt: 'Tên nhóm nghiệp vụ mới', validateInput: value => value.trim() ? undefined : 'Tên nhóm không được để trống' });
                if (!name) return;
                groupName = name.trim();
                await createProjectBusinessGroup(groupName);
            }
            try {
                const added = await addProjectResourceToBusinessGroup(groupName, resourceType, resource.id);
                refresh();
                vscode.window.showInformationMessage(added ? `Đã thêm vào nhóm "${groupName}".` : 'Tài nguyên đã có trong nhóm.');
            } catch (error) { vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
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
