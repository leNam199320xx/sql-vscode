import * as vscode from 'vscode';
import * as path from 'path';
import {
    getActiveProject,
    getRecentProjects,
    getLegacyGroupMembers,
    resolveSqlResourcePath,
    ProjectTableResource,
    ProjectSqlResource
} from './projectService.js';

export class ProjectTreeItem extends vscode.TreeItem {
    constructor(
        label: string,
        collapsibleState: vscode.TreeItemCollapsibleState,
        public readonly kind: 'project' | 'category' | 'table' | 'sqlFile' | 'legacyGroup' | 'recent',
        public readonly payload?: ProjectTableResource | ProjectSqlResource | string,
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

    refresh(): void { this.emitter.fire(); }
    getTreeItem(element: ProjectTreeItem): vscode.TreeItem { return element; }

    async getChildren(element?: ProjectTreeItem): Promise<ProjectTreeItem[]> {
        if (!element) {
            const active = await getActiveProject();
            if (active) {
                return [new ProjectTreeItem(active.manifest.name, vscode.TreeItemCollapsibleState.Expanded, 'project', undefined, active.manifestPath)];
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
            const tablesLabel = `Tables (${m.tables.length})`;
            const sqlLabel = `SQL Scripts (${m.sqlFiles.length})`;
            const groupCount = m.legacyGroups.length;
            return [
                new ProjectTreeItem(`Connections (${m.connections.length})`, vscode.TreeItemCollapsibleState.Collapsed, 'category', 'connections', active.manifestPath),
                new ProjectTreeItem(tablesLabel, vscode.TreeItemCollapsibleState.Collapsed, 'category', 'tables', active.manifestPath),
                new ProjectTreeItem(sqlLabel, vscode.TreeItemCollapsibleState.Collapsed, 'category', 'sql', active.manifestPath),
                new ProjectTreeItem(`Business Groups (${groupCount})`, vscode.TreeItemCollapsibleState.Collapsed, 'category', 'groups', active.manifestPath),
                new ProjectTreeItem('Visual ETL', vscode.TreeItemCollapsibleState.None, 'category'),
                new ProjectTreeItem('Schedules', vscode.TreeItemCollapsibleState.None, 'category'),
                new ProjectTreeItem('Documentation', vscode.TreeItemCollapsibleState.None, 'category')
            ];
        }

        if (element.kind === 'category') {
            const active = await getActiveProject();
            if (!active) return [];
            if (element.payload === 'connections') {
                return active.manifest.connections.map(connection => {
                    const item = new ProjectTreeItem(connection.name, vscode.TreeItemCollapsibleState.None, 'category');
                    item.description = connection.connectionKey;
                    item.iconPath = new vscode.ThemeIcon('database');
                    return item;
                });
            }
            if (element.payload === 'tables') {
                return active.manifest.tables.map(resource =>
                    new ProjectTreeItem(resource.table, vscode.TreeItemCollapsibleState.None, 'table', resource, active.manifestPath)
                );
            }
            if (element.payload === 'sql') {
                return active.manifest.sqlFiles.map(resource =>
                    new ProjectTreeItem(resource.displayName, vscode.TreeItemCollapsibleState.None, 'sqlFile', resource, active.manifestPath)
                );
            }
            if (element.payload === 'groups') {
                return active.manifest.legacyGroups.map(name =>
                    new ProjectTreeItem(name, vscode.TreeItemCollapsibleState.Collapsed, 'legacyGroup', name, active.manifestPath)
                );
            }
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
                return item;
            });
        }
        return [];
    }
}
