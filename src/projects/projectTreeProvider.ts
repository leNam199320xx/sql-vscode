import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs/promises';
import { onDidChangeTableGroups } from '../database/tableGroups.js';
import { listVisualEtlWorkflows } from '../visualEtl/visualEtlService.js';
import { listVisualEtlSubworkflows } from '../visualEtl/subworkflowService.js';
import type { VisualEtlWorkflow } from '../visualEtl/types.js';
import { loadConfigsFromFile } from '../database/configService.js';
import { getConnectionKey } from '../database/connectionPool.js';
import {
    getActiveProject,
    getRecentProjects,
    getLegacyGroupMembers,
    resolveSqlResourcePath,
    ProjectTableResource,
    ProjectSqlResource,
    ProjectManifest
} from './projectService.js';

export class ProjectTreeItem extends vscode.TreeItem {
    constructor(
        label: string,
        collapsibleState: vscode.TreeItemCollapsibleState,
        public readonly kind: 'project' | 'category' | 'table' | 'sqlFile' | 'sqlFolder' | 'legacyGroup' | 'recent' | 'documentation' | 'visualEtlWorkflow' | 'visualEtlSubworkflow',
        public readonly payload?: ProjectTableResource | ProjectSqlResource | VisualEtlWorkflow | import('../visualEtl/types.js').VisualEtlSubworkflow | string,
        public readonly manifestPath?: string
    ) {
        super(label, collapsibleState);
        if (kind === 'project' || kind === 'recent') {
            this.iconPath = new vscode.ThemeIcon('project');
            this.contextValue = kind === 'project' ? 'sqlProjectActive' : 'sqlProjectRecent';
            if (kind === 'recent' && typeof payload === 'string') {
                this.command = { command: 'sql-table-reader.openRecentProject', title: 'Open Project', arguments: [payload] };
            }
        } else if (kind === 'category') {
            this.iconPath = new vscode.ThemeIcon('folder');
            this.contextValue = 'sqlProjectCategory';
        } else if (kind === 'table') {
            this.iconPath = new vscode.ThemeIcon('table');
            this.contextValue = 'sqlProjectTable';
            const resource = payload as ProjectTableResource;
            this.id = `sqlProjectTable:${resource.id}`;
            const status = resource.metadata?.status;
            const statusLabel = status === 'ok' ? '✓ Synced'
                : status === 'missing-connection' ? '⚠ Missing connection'
                    : status === 'missing-object' ? '⚠ Missing object'
                        : status === 'error' ? '⚠ Sync error' : 'Not synced';
            this.description = `${resource.connectionName} • ${statusLabel}`;
            this.tooltip = new vscode.MarkdownString([
                `**${resource.table}**`,
                `Connection: ${resource.connectionName}`,
                `Type: ${resource.objectType}`,
                `Status: ${statusLabel}`,
                resource.metadata?.syncedAt ? `Last sync: ${resource.metadata.syncedAt}` : '',
                resource.metadata?.message ?? '',
                resource.metadata?.columns ? `Columns: ${resource.metadata.columns.length}` : '',
                resource.metadata?.primaryKeys?.length ? `Primary key: ${resource.metadata.primaryKeys.join(', ')}` : ''
            ].filter(Boolean).join('\n\n'));
            this.iconPath = new vscode.ThemeIcon(
                status === 'ok' ? 'table' : status ? 'warning' : 'table'
            );
            const config = loadConfigsFromFile().find(candidate => getConnectionKey(candidate) === resource.connectionKey);
            if (config) {
                this.command = {
                    command: 'sql-table-reader.openTableFromTree',
                    title: 'Mở dữ liệu Table',
                    arguments: [config, resource.table]
                };
            }
        } else if (kind === 'sqlFile') {
            this.iconPath = new vscode.ThemeIcon('file-code');
            this.contextValue = 'sqlProjectSqlFile';
            const resource = payload as ProjectSqlResource;
            this.id = `sqlProjectSqlFile:${resource.id}`;
            this.description = resource.mode === 'copy' ? 'Project copy' : 'Linked file';
            this.tooltip = resource.path;
            if (manifestPath) {
                const target = resolveSqlResourcePath(manifestPath, resource);
                this.command = {
                    command: 'vscode.open',
                    title: 'Open SQL Script',
                    arguments: [vscode.Uri.file(target)]
                };
            }
        } else if (kind === 'sqlFolder') {
            this.iconPath = new vscode.ThemeIcon('folder');
            this.contextValue = 'sqlProjectSqlFolder';
            this.id = `sqlProjectSqlFolder:${String(payload)}`;
            this.tooltip = String(payload);
        } else if (kind === 'visualEtlWorkflow') {
            const workflow = payload as VisualEtlWorkflow;
            this.iconPath = new vscode.ThemeIcon('workflow');
            this.contextValue = 'sqlProjectVisualEtlWorkflow';
            this.id = `sqlProjectVisualEtlWorkflow:${workflow.id}`;
            this.description = `${workflow.nodes.length} nodes • ${workflow.edges.length} edges`;
            this.tooltip = workflow.description || `Visual ETL Workflow • ${workflow.id}`;
            this.command = {
                command: 'sql-table-reader.openVisualEtlWorkflow',
                title: 'Open Visual ETL Workflow',
                arguments: [workflow.id]
            };
        } else if (kind === 'visualEtlSubworkflow') {
            const item = payload as import('../visualEtl/types.js').VisualEtlSubworkflow;
            this.iconPath = new vscode.ThemeIcon('symbol-interface');
            this.contextValue = 'sqlProjectVisualEtlSubworkflow';
            this.id = 'sqlProjectVisualEtlSubworkflow:' + item.id;
            this.description = 'v' + item.version + ' • ' + item.inputs.length + ' inputs / ' + item.outputs.length + ' outputs';
            this.tooltip = item.description || 'Reusable Visual ETL Subworkflow';
            this.command = { command: 'sql-table-reader.openVisualEtlSubworkflowJson', title: 'Open Subworkflow JSON', arguments: [this] };
        } else if (kind === 'documentation') {
            this.iconPath = new vscode.ThemeIcon('book');
            this.contextValue = 'sqlProjectDocumentationResource';
            const resource = payload as ProjectTableResource | ProjectSqlResource;
            this.id = `sqlProjectDocumentation:${resource.id}`;
        } else {
            this.iconPath = new vscode.ThemeIcon('folder');
            this.contextValue = 'sqlProjectLegacyGroup';
            this.description = `${getLegacyGroupMembers(String(payload)).length} đối tượng`;
        }
    }
}

export class ProjectTreeProvider implements vscode.TreeDataProvider<ProjectTreeItem> {
    private readonly emitter = new vscode.EventEmitter<ProjectTreeItem | undefined | void>();
    readonly onDidChangeTreeData = this.emitter.event;

    constructor() {
        onDidChangeTableGroups.event(() => this.emitter.fire());
    }

    refresh(): void { this.emitter.fire(); }
    getTreeItem(element: ProjectTreeItem): vscode.TreeItem { return element; }

    async getChildren(element?: ProjectTreeItem): Promise<ProjectTreeItem[]> {
        if (!element) {
            const active = await getActiveProject();
            if (active) {
                const projectItem = new ProjectTreeItem(active.manifest.name, vscode.TreeItemCollapsibleState.Expanded, 'project', undefined, active.manifestPath);
                const defaultConnection = active.manifest.connections.find(item => item.connectionKey === active.manifest.defaultConnectionKey);
                projectItem.description = [
                    defaultConnection ? `DB: ${defaultConnection.name}` : 'No default connection',
                    active.manifest.defaultSchema ? `Schema: ${active.manifest.defaultSchema}` : ''
                ].filter(Boolean).join(' • ');
                projectItem.tooltip = `Project: ${active.manifest.name}\nDefault connection: ${defaultConnection?.name ?? 'Not configured'}\nDefault schema: ${active.manifest.defaultSchema ?? 'dbo'}`;
                return [projectItem];
            }
            return getRecentProjects().map(item =>
                new ProjectTreeItem(item.name, vscode.TreeItemCollapsibleState.None, 'recent', item.manifestPath)
            ).concat(getRecentProjects().length ? [] : [
                new ProjectTreeItem('Chưa có Project. Chọn Create Project để bắt đầu.', vscode.TreeItemCollapsibleState.None, 'category')
            ]);
        }

        if (element.kind === 'project') {
            const active = await getActiveProject();
            if (!active) return [];
            const m = active.manifest;
            const resourceCount = m.tables.length + m.sqlFiles.length;
            const groupCount = m.legacyGroups.length;
            return [
                new ProjectTreeItem(`Connections (${m.connections.length})`, vscode.TreeItemCollapsibleState.Collapsed, 'category', 'connections', active.manifestPath),
                new ProjectTreeItem(`Resource Catalog (${resourceCount})`, vscode.TreeItemCollapsibleState.Collapsed, 'category', 'catalog', active.manifestPath),
                new ProjectTreeItem(`Business Groups (${groupCount})`, vscode.TreeItemCollapsibleState.Collapsed, 'category', 'groups', active.manifestPath),
                new ProjectTreeItem(`Visual ETL (${(await listVisualEtlWorkflows()).length})`, vscode.TreeItemCollapsibleState.Collapsed, 'category', 'visual-etl', active.manifestPath),
                new ProjectTreeItem('Schedules', vscode.TreeItemCollapsibleState.None, 'category'),
                new ProjectTreeItem('Documentation', vscode.TreeItemCollapsibleState.Collapsed, 'category', 'documentation', active.manifestPath)
            ];
        }

        if (element.kind === 'category') {
            const active = await getActiveProject();
            if (!active) return [];
            if (element.payload === 'visual-etl') {
                const workflows = await listVisualEtlWorkflows();
                const subworkflows = await listVisualEtlSubworkflows();
                return [
                    new ProjectTreeItem('Workflows (' + workflows.length + ')', vscode.TreeItemCollapsibleState.Collapsed, 'category', 'visual-etl-workflows', active.manifestPath),
                    new ProjectTreeItem('Subworkflows (' + subworkflows.length + ')', vscode.TreeItemCollapsibleState.Collapsed, 'category', 'visual-etl-subworkflows', active.manifestPath)
                ];
            }
            if (element.payload === 'visual-etl-workflows') {
                return (await listVisualEtlWorkflows()).map(workflow =>
                    new ProjectTreeItem(workflow.name, vscode.TreeItemCollapsibleState.None, 'visualEtlWorkflow', workflow, active.manifestPath)
                );
            }
            if (element.payload === 'visual-etl-subworkflows') {
                return (await listVisualEtlSubworkflows()).map(item =>
                    new ProjectTreeItem(item.name, vscode.TreeItemCollapsibleState.None, 'visualEtlSubworkflow', item, active.manifestPath)
                );
            }
            if (element.payload === 'documentation') {
                const overview = new ProjectTreeItem('Project Overview', vscode.TreeItemCollapsibleState.None, 'category', 'documentation-overview', active.manifestPath);
                overview.contextValue = 'sqlProjectDocumentationOverview';
                overview.iconPath = new vscode.ThemeIcon('book');
                overview.description = active.manifest.documentation?.overview ? 'Description available' : 'Not documented';
                const resourceItems = [
                    ...active.manifest.tables.map(resource => ({ resource, label: resource.table })),
                    ...active.manifest.sqlFiles.map(resource => ({ resource, label: resource.displayName }))
                ].map(({ resource, label }) => {
                    const doc = active.manifest.documentation?.resources?.[resource.id];
                    const item = new ProjectTreeItem(label, vscode.TreeItemCollapsibleState.None, 'documentation', resource, active.manifestPath);
                    item.description = doc?.description ? doc.description : 'No description';
                    item.tooltip = [doc?.description, doc?.notes, doc?.tags?.length ? `Tags: ${doc.tags.join(', ')}` : ''].filter(Boolean).join('\\n\\n') || 'Chưa có tài liệu nghiệp vụ.';
                    return item;
                });
                return [overview, ...resourceItems];
            }
            if (element.payload === 'connections') {
                return active.manifest.connections.map(connection => {
                    const item = new ProjectTreeItem(connection.name, vscode.TreeItemCollapsibleState.None, 'category');
                    item.description = [connection.connectionKey, connection.connectionKey === active.manifest.defaultConnectionKey ? 'Default' : ''].filter(Boolean).join(' • ');
                    item.iconPath = new vscode.ThemeIcon('database');
                    return item;
                });
            }
            if (element.payload === 'catalog') {
                return [
                    new ProjectTreeItem(`Database Objects (${active.manifest.tables.length})`, vscode.TreeItemCollapsibleState.Collapsed, 'category', 'catalog-tables', active.manifestPath),
                    new ProjectTreeItem(`SQL Scripts (${active.manifest.sqlFiles.length})`, vscode.TreeItemCollapsibleState.Collapsed, 'category', 'catalog-sql', active.manifestPath)
                ];
            }
            if (element.payload === 'catalog-tables') {
                return active.manifest.tables.map(resource =>
                    new ProjectTreeItem(resource.table, vscode.TreeItemCollapsibleState.None, 'table', resource, active.manifestPath)
                );
            }
            if (element.payload === 'catalog-sql') {
                return this.getSqlChildren(active.manifestPath, active.manifest, 'resources/sql');
            }
            if (element.payload === 'groups') {
                return active.manifest.legacyGroups.map(name => {
                    const item = new ProjectTreeItem(name, vscode.TreeItemCollapsibleState.Collapsed, 'legacyGroup', name, active.manifestPath);
                    (item as any).groupName = name;
                    return item;
                });
            }
        }

        if (element.kind === 'sqlFolder') {
            const active = await getActiveProject();
            if (!active) return [];
            return this.getSqlChildren(active.manifestPath, active.manifest, String(element.payload));
        }

        if (element.kind === 'legacyGroup') {
            const active = await getActiveProject();
            if (!active) return [];
            return getLegacyGroupMembers(String(element.payload)).map(member => {
                const item = new ProjectTreeItem(
                    member.objectType === 'sqlFile' ? path.basename(member.table) : member.table,
                    vscode.TreeItemCollapsibleState.None,
                    member.objectType === 'sqlFile' ? 'sqlFile' : 'table',
                    member.objectType === 'sqlFile'
                        ? { id: `legacy-${member.table}`, displayName: path.basename(member.table), path: member.table, mode: 'link' }
                        : { id: `legacy-${member.connectionKey}-${member.table}`, connectionKey: member.connectionKey, connectionName: member.connectionName, table: member.table, objectType: member.objectType ?? 'table' },
                    active.manifestPath
                );
                // Legacy group members are references owned by the old grouping feature,
                // not direct resources in this Project manifest.
                item.contextValue = 'sqlProjectLegacyMember';
                (item as any).groupName = String(element.payload);
                (item as any).groupMember = member;
                if (member.objectType !== 'sqlFile') {
                    const config = loadConfigsFromFile().find(candidate => getConnectionKey(candidate) === member.connectionKey);
                    if (config) {
                        item.command = {
                            command: 'sql-table-reader.openTableFromTree',
                            title: 'Mở dữ liệu Table',
                            arguments: [config, member.table]
                        };
                    } else {
                        item.tooltip = `Connection không tồn tại: ${member.connectionName}\nObject: ${member.table}`;
                    }
                }
                return item;
            });
        }
        return [];
    }
    private async getSqlChildren(
        manifestPath: string,
        manifest: ProjectManifest,
        relativeFolder: string
    ): Promise<ProjectTreeItem[]> {
        const projectRoot = path.dirname(manifestPath);
        const folderPath = path.resolve(projectRoot, relativeFolder);
        const folders = new Map<string, string>();
        const files: ProjectSqlResource[] = [];
        for (const resource of manifest.sqlFiles) {
            if (resource.mode === 'link') {
                if (relativeFolder === 'resources/sql') files.push(resource);
                continue;
            }
            const normalized = resource.path.replace(/\\\\/g, '/');
            const parent = path.posix.dirname(normalized);
            if (parent === relativeFolder) {
                files.push(resource);
            } else if (parent.startsWith(relativeFolder + '/')) {
                const child = parent.slice(relativeFolder.length + 1).split('/')[0];
                folders.set(child, path.posix.join(relativeFolder, child));
            }
        }
        try {
            const entries = await fs.readdir(folderPath, { withFileTypes: true });
            for (const entry of entries) {
                if (entry.isDirectory()) folders.set(entry.name, path.posix.join(relativeFolder, entry.name));
            }
        } catch { /* The folder may not have been created yet. */ }
        const folderItems = [...folders.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, rel]) =>
            new ProjectTreeItem(name, vscode.TreeItemCollapsibleState.Collapsed, 'sqlFolder', rel, manifestPath)
        );
        const fileItems = files.sort((a, b) => a.displayName.localeCompare(b.displayName)).map(resource => {
            const item = new ProjectTreeItem(resource.displayName, vscode.TreeItemCollapsibleState.None, 'sqlFile', resource, manifestPath);
            const connection = manifest.connections.find(entry =>
                entry.connectionKey === (resource.connectionKey || manifest.defaultConnectionKey)
            );
            item.description = [
                resource.mode === 'copy' ? 'Project copy' : 'Linked file',
                connection?.name ?? 'No connection',
                resource.schema || manifest.defaultSchema || 'dbo'
            ].join(' • ');
            item.tooltip = [
                resource.path,
                `Connection: ${connection?.name ?? 'Select when running'}`,
                `Schema: ${resource.schema || manifest.defaultSchema || 'dbo'}`
            ].join('\n');
            return item;
        });
        return [...folderItems, ...fileItems];
    }


}
