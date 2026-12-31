import * as vscode from 'vscode';
import {
    NamedSqlConfig,
    getConnectionKey,
    fetchTableList,
    fetchViewList,
    fetchStoredProcedureList,
    fetchStoredProcedureTableList,
    loadConfigsFromFile
} from './sqlService';
import {
    GroupMember,
    getGroups,
    onDidChangeTableGroups
} from './database/tableGroups';
import type { DataCheckRunResult } from './database/dataChecks';
import { getTodayKey } from './database/dataChecks';

export class DbTreeItem extends vscode.TreeItem {
    /** Tên nhóm khi item là nhóm hoặc thành viên của nhóm. */
    public groupName?: string;
    /** Dữ liệu gốc của thành viên nhóm, kể cả khi kết nối hiện tại không tồn tại. */
    public groupMember?: GroupMember;

    constructor(
        public readonly label: string,
        public readonly collapsibleState: vscode.TreeItemCollapsibleState,
        public readonly itemType:
            | 'database'
            | 'table'
            | 'view'
            | 'procedure'
            | 'sqlFile'
            | 'category'
            | 'message'
            | 'group',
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
            this.description = `${members?.length ?? 0} đối tượng`;
        } else if (itemType === 'view') {
            this.iconPath = new vscode.ThemeIcon('eye');
            this.contextValue = 'sqlViewItem';
            this.command = {
                command: 'sql-table-reader.openViewFromTree',
                title: 'Mở View',
                arguments: [this.dbConfig, this.tableName]
            };
        } else if (itemType === 'sqlFile') {
            this.iconPath = new vscode.ThemeIcon('file-code');
            this.contextValue = 'sqlFileGroupMemberItem';
            if (tableName) {
                this.command = { command: 'vscode.open', title: 'Mở SQL Script', arguments: [vscode.Uri.file(tableName)] };
            }
        } else if (itemType === 'procedure') {
            this.iconPath = new vscode.ThemeIcon('symbol-function');
            this.contextValue = 'procedureItem';
            this.command = {
                command: 'sql-table-reader.openProcedureFromTree',
                title: 'Mở Stored Procedure',
                arguments: [this.dbConfig, this.tableName]
            };
        } else if (itemType === 'category') {
            this.iconPath = new vscode.ThemeIcon('folder');
            this.contextValue = 'databaseCategory';
        }
        else {
            this.iconPath = new vscode.ThemeIcon('info');
        }
    }
}
type DatabaseCategory =
    | 'tables'
    | 'views'
    | 'procedures';

export class SqlTreeDataProvider implements vscode.TreeDataProvider<DbTreeItem> {
    private _onDidChangeTreeData = new vscode.EventEmitter<DbTreeItem | undefined | void>();
    readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

    private static readonly CACHE_PREFIX = 'sqlTableListCache::';
    private filterText: string = '';
    private dataCheckStatuses = new Map<string, DataCheckRunResult>();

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
        if (
            element.itemType === 'table' &&
            element.dbConfig &&
            element.tableName
        ) {
            const status = this.dataCheckStatuses.get(
                this.dataCheckKey(element.dbConfig, element.tableName)
            );

            if (status) {
                const passed = status.results.filter(result =>
                    result.success
                ).length;
                const isToday = status.date === getTodayKey();

                element.iconPath = new vscode.ThemeIcon(
                    status.success ? 'pass-filled' : 'warning',
                    new vscode.ThemeColor(
                        status.success
                            ? 'testing.iconPassed'
                            : 'testing.iconFailed'
                    )
                );
                element.description = `${
                    status.success ? '✓' : '⚠'
                } ${passed}/${status.results.length} nguồn ${
                    isToday ? 'hôm nay' : status.date
                }`;
                element.tooltip = new vscode.MarkdownString(
                    [
                        `**Kiểm tra dữ liệu ${status.date}**`,
                        '',
                        ...status.results.map(result =>
                            `${result.success ? '✅' : '❌'} ${result.name}: ${result.value}`
                        )
                    ].join('\n')
                );
            }
        }

        return element;
    }

    private dataCheckKey(
        config: NamedSqlConfig,
        tableName: string
    ): string {
        return `${getConnectionKey(config)}|${tableName
            .replace(/\s*\.\s*/g, '.')
            .replace(/[\[\]]/g, '')
            .toLowerCase()}`;
    }

    setDataCheckStatus(
        config: NamedSqlConfig,
        tableName: string,
        status: DataCheckRunResult
    ): void {
        this.dataCheckStatuses.set(
            this.dataCheckKey(config, tableName),
            status
        );
        this._onDidChangeTreeData.fire();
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
            const matching = members.filter(member => this.tableMatchesFilter(member.objectType === 'sqlFile' ? member.table.split(/[\\/]/).pop() ?? member.table : member.table));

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
            if ((member.objectType ?? 'table') === 'sqlFile') {
                const fileName = member.table.split(/[\\/]/).pop() ?? member.table;
                const item = new DbTreeItem(fileName, vscode.TreeItemCollapsibleState.None, 'sqlFile', undefined, member.table);
                item.description = member.connectionName;
                item.tooltip = member.table;
                item.groupName = group.groupName;
                item.groupMember = member;
                return item;
            }
            const cfg = configs.find(c => getConnectionKey(c) === member.connectionKey);

            if (!cfg) {
                const missing = new DbTreeItem(
                    member.table,
                    vscode.TreeItemCollapsibleState.None,
                    'message'
                );
                missing.description = `${member.connectionName} (chưa có cấu hình)`;
                missing.contextValue = `${member.objectType ?? 'table'}GroupMemberItem`;
                missing.groupName = group.groupName;
                missing.groupMember = member;
                return missing;
            }

            const itemType = member.objectType ?? 'table';
            const item = new DbTreeItem(
                member.table,
                itemType === 'procedure'
                    ? vscode.TreeItemCollapsibleState.Collapsed
                    : vscode.TreeItemCollapsibleState.None,
                itemType,
                cfg,
                member.table
            );
            item.description = member.connectionName;
            item.contextValue = `${itemType}GroupMemberItem`;
            item.groupName = group.groupName;
            item.groupMember = member;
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

        // Cấp 2: Các danh mục của Database
        if (element.itemType === 'database' && element.dbConfig) {
            const cfg = element.dbConfig;

            return [
                new DbTreeItem(
                    'Tables',
                    vscode.TreeItemCollapsibleState.Collapsed,
                    'category',
                    cfg
                ),
                new DbTreeItem(
                    'Views',
                    vscode.TreeItemCollapsibleState.Collapsed,
                    'category',
                    cfg
                ),
                new DbTreeItem(
                    'Stored Procedures',
                    vscode.TreeItemCollapsibleState.Collapsed,
                    'category',
                    cfg
                )
            ];
        }

        // Cấp 3: Nội dung từng danh mục
        if (element.itemType === 'category' && element.dbConfig) {
            const categoryMap: Record<string, DatabaseCategory> = {
                'Tables': 'tables',
                'Views': 'views',
                'Stored Procedures': 'procedures'
            };

            const category = categoryMap[element.label];

            if (!category) {
                return [];
            }

            return this.getCategoryItems(element.dbConfig, category);
        }
        
        // Cấp 4: Các bảng được Stored Procedure sử dụng
        if (element.itemType === 'procedure' && element.dbConfig && element.tableName) {
            try {
                const tables = await fetchStoredProcedureTableList(
                    element.dbConfig,
                    element.tableName
                );

                if (tables.length === 0) {
                    return [
                        new DbTreeItem(
                            '(Không tìm thấy bảng tham chiếu)',
                            vscode.TreeItemCollapsibleState.None,
                            'message'
                        )
                    ];
                }

                const filtered = this.filterText
                    ? tables.filter(name =>
                        name.toLowerCase().includes(this.filterText)
                    )
                    : tables;

                return filtered.map(tableName =>
                    new DbTreeItem(
                        tableName,
                        vscode.TreeItemCollapsibleState.None,
                        'table',
                        element.dbConfig,
                        tableName
                    )
                );
            } catch (err: any) {
                return [
                    new DbTreeItem(
                        `Lỗi tải bảng: ${err.message}`,
                        vscode.TreeItemCollapsibleState.None,
                        'message'
                    )
                ];
            }
        }
        return [];
    }
    private async getCachedTableList(
        cfg: NamedSqlConfig
    ): Promise<string[]> {
        const storageKey =
            SqlTreeDataProvider.CACHE_PREFIX + getConnectionKey(cfg);

        let tables =
            this.context.workspaceState.get<string[]>(storageKey);

        if (!tables) {
            tables = await fetchTableList(cfg);

            if (tables.length > 0) {
                await this.context.workspaceState.update(
                    storageKey,
                    tables
                );
            }
        }

        return tables;
    }
    private async getCategoryItems(
        cfg: NamedSqlConfig,
        category: DatabaseCategory
    ): Promise<DbTreeItem[]> {
        let items: string[] = [];

        try {
            switch (category) {
                case 'tables':
                    items = await this.getCachedTableList(cfg);
                    break;

                case 'views':
                    items = await fetchViewList(cfg);
                    break;

                case 'procedures':
                    items = await fetchStoredProcedureList(cfg);
                    break;
            }
        } catch (err: any) {
            return [
                new DbTreeItem(
                    `Lỗi tải dữ liệu: ${err.message}`,
                    vscode.TreeItemCollapsibleState.None,
                    'message'
                )
            ];
        }

        const filtered = this.filterText
            ? items.filter(name =>
                name.toLowerCase().includes(this.filterText)
            )
            : items;

        if (filtered.length === 0) {
            return [
                new DbTreeItem(
                    `(Không tìm thấy ${category} phù hợp)`,
                    vscode.TreeItemCollapsibleState.None,
                    'message'
                )
            ];
        }

        const itemType =
            category === 'tables' ? 'table' :
                category === 'views' ? 'view' :
                    'procedure';

        return filtered.map(name =>
            new DbTreeItem(
                name,
                itemType === 'procedure'
                    ? vscode.TreeItemCollapsibleState.Collapsed
                    : vscode.TreeItemCollapsibleState.None,
                itemType,
                cfg,
                name
            )
        );
    }
}
