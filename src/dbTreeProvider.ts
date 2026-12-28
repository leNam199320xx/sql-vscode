import * as vscode from 'vscode';
import {
    NamedSqlConfig,
    getConnectionKey,
    fetchTableList,
    loadConfigsFromFile
} from './sqlService';
import {
    GroupMember,
    getGroups,
    onDidChangeTableGroups
} from './database/tableGroups';

export class DbTreeItem extends vscode.TreeItem {
    /** Tên nhóm khi item là nhóm hoặc thành viên của nhóm. */
    public groupName?: string;

    constructor(
        public readonly label: string,
        public readonly collapsibleState: vscode.TreeItemCollapsibleState,
        public readonly itemType: 'database' | 'table' | 'message' | 'group',
        public readonly dbConfig?: NamedSqlConfig,
        public readonly tableName?: string,
        public readonly members?: GroupMember[]
    ) {
        super(label, collapsibleState);

        if (itemType === 'database') {
            this.iconPath = new vscode.ThemeIcon('database');
            this.description = `${dbConfig?.server} • ${dbConfig?.database}`;
            this.contextValue = 'databaseItem';
        } else if (itemType === 'table') {
            this.iconPath = new vscode.ThemeIcon('table');
            this.contextValue = 'tableItem';
            this.command = {
                command: 'sql-table-reader.openTableFromTree',
                title: 'Mở bảng dữ liệu',
                arguments: [this.dbConfig, this.tableName]
            };
        } else if (itemType === 'group') {
            this.iconPath = new vscode.ThemeIcon('folder');
            this.contextValue = 'groupItem';
            this.description = `${members?.length ?? 0} bảng`;
        } else {
            this.iconPath = new vscode.ThemeIcon('info');
        }
    }
}

export class SqlTreeDataProvider implements vscode.TreeDataProvider<DbTreeItem> {
    private _onDidChangeTreeData = new vscode.EventEmitter<DbTreeItem | undefined | void>();
    readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

    private static readonly CACHE_PREFIX = 'sqlTableListCache::';
    private filterText: string = '';

    constructor(private context: vscode.ExtensionContext) {
        onDidChangeTableGroups.event(() => this._onDidChangeTreeData.fire());
    }

    /**
     * Thiết lập từ khóa lọc và cập nhật giao diện Sidebar
     */
    async setFilter(text: string): Promise<void> {
        this.filterText = text.trim().toLowerCase();
        // Cập nhật biến ngữ cảnh để hiện/ẩn nút Xóa bộ lọc trên thanh tiêu đề
        await vscode.commands.executeCommand('setContext', 'sqlTablesFiltered', this.filterText.length > 0);
        this._onDidChangeTreeData.fire();
    }

    getFilter(): string {
        return this.filterText;
    }

    async refresh(): Promise<void> {
        const keys = this.context.workspaceState.keys();
        for (const key of keys) {
            if (key.startsWith(SqlTreeDataProvider.CACHE_PREFIX)) {
                await this.context.workspaceState.update(key, undefined);
            }
        }
        this._onDidChangeTreeData.fire();
    }

    getTreeItem(element: DbTreeItem): vscode.TreeItem {
        return element;
    }

    private tableMatchesFilter(tableName: string): boolean {
        return !this.filterText || tableName.toLowerCase().includes(this.filterText);
    }

    /**
     * Các nhóm nghiệp vụ, hiển thị ở đầu sidebar.
     * Khi đang lọc, nhóm không có thành viên khớp sẽ bị ẩn.
     */
    private buildGroupRootItems(): DbTreeItem[] {
        const items: DbTreeItem[] = [];

        for (const [name, members] of Object.entries(getGroups())) {
            const matching = members.filter(member => this.tableMatchesFilter(member.table));

            if (this.filterText && matching.length === 0) {
                continue;
            }

            const item = new DbTreeItem(
                name,
                vscode.TreeItemCollapsibleState.Expanded,
                'group',
                undefined,
                undefined,
                matching
            );
            item.groupName = name;
            items.push(item);
        }

        return items;
    }

    /**
     * Thành viên của một nhóm. Thành viên có kết nối đã cấu hình thì mở được,
     * còn lại chỉ hiển thị để người dùng biết.
     */
    private buildMemberItems(group: DbTreeItem): DbTreeItem[] {
        const configs = loadConfigsFromFile();

        return (group.members ?? []).map(member => {
            const cfg = configs.find(c => getConnectionKey(c) === member.connectionKey);

            if (!cfg) {
                const missing = new DbTreeItem(
                    member.table,
                    vscode.TreeItemCollapsibleState.None,
                    'message'
                );
                missing.description = `${member.connectionName} (chưa có cấu hình)`;
                missing.contextValue = 'groupMemberItem';
                missing.groupName = group.groupName;
                return missing;
            }

            const item = new DbTreeItem(
                member.table,
                vscode.TreeItemCollapsibleState.None,
                'table',
                cfg,
                member.table
            );
            item.description = member.connectionName;
            item.contextValue = 'groupMemberItem';
            item.groupName = group.groupName;
            return item;
        });
    }

    async getChildren(element?: DbTreeItem): Promise<DbTreeItem[]> {
        // Cấp 1: Nhóm nghiệp vụ, rồi đến danh sách Database
        if (!element) {
            const configs = loadConfigsFromFile();
            const groupItems = this.buildGroupRootItems();

            if (configs.length === 0) {
                return [
                    ...groupItems,
                    new DbTreeItem(
                        'Chưa có dbconfig.json (Chạy lệnh Read Table để tạo mẫu)',
                        vscode.TreeItemCollapsibleState.None,
                        'message'
                    )
                ];
            }

            const items: DbTreeItem[] = [...groupItems];

            // Nếu đang lọc, hiển thị thêm 1 dòng thông báo từ khóa ở trên cùng
            if (this.filterText) {
                const filterBanner = new DbTreeItem(
                    `Đang lọc: "${this.filterText}" (Bấm nút Xóa bộ lọc để hủy)`,
                    vscode.TreeItemCollapsibleState.None,
                    'message'
                );
                filterBanner.iconPath = new vscode.ThemeIcon('filter-filled');
                items.unshift(filterBanner);
            }

            for (const cfg of configs) {
                const storageKey = SqlTreeDataProvider.CACHE_PREFIX + getConnectionKey(cfg);
                const hasCache = this.context.workspaceState.get<string[]>(storageKey) !== undefined;

                // Tự động mở rộng nếu đã có cache hoặc đang bật chế độ lọc
                const state = (hasCache || this.filterText)
                    ? vscode.TreeItemCollapsibleState.Expanded
                    : vscode.TreeItemCollapsibleState.Collapsed;

                items.push(
                    new DbTreeItem(
                        cfg.name || cfg.database || 'SQL Server',
                        state,
                        'database',
                        cfg
                    )
                );
            }

            return items;
        }

        // Cấp 2: Thành viên của một nhóm
        if (element.itemType === 'group') {
            return this.buildMemberItems(element);
        }

        // Cấp 2: Danh sách Table của Database (có áp dụng bộ lọc)
        if (element.itemType === 'database' && element.dbConfig) {
            const cfg = element.dbConfig;
            const storageKey = SqlTreeDataProvider.CACHE_PREFIX + getConnectionKey(cfg);

            let tables = this.context.workspaceState.get<string[]>(storageKey);

            // Nếu chưa có cache thì tải từ DB
            if (!tables) {
                try {
                    tables = await fetchTableList(cfg);
                    if (tables.length > 0) {
                        await this.context.workspaceState.update(storageKey, tables);
                    }
                } catch (err: any) {
                    vscode.window.showErrorMessage(`Lỗi kết nối [${cfg.name || cfg.database}]: ${err.message}`);
                    return [new DbTreeItem(`Lỗi kết nối: ${err.message}`, vscode.TreeItemCollapsibleState.None, 'message')];
                }
            }

            if (!tables || tables.length === 0) {
                return [new DbTreeItem('(Không có bảng nào)', vscode.TreeItemCollapsibleState.None, 'message')];
            }

            // Áp dụng lọc theo từ khóa nếu có
            const filteredTables = this.filterText
                ? tables.filter(tbl => tbl.toLowerCase().includes(this.filterText))
                : tables;

            if (filteredTables.length === 0) {
                return [
                    new DbTreeItem(
                        `(Không tìm thấy bảng khớp "${this.filterText}")`,
                        vscode.TreeItemCollapsibleState.None,
                        'message'
                    )
                ];
            }

            return filteredTables.map(
                tbl => new DbTreeItem(tbl, vscode.TreeItemCollapsibleState.None, 'table', cfg, tbl)
            );
        }

        return [];
    }
}
