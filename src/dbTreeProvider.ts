import * as vscode from 'vscode';
import {
    NamedSqlConfig,
    getConnectionKey,
    fetchTableList,
    loadConfigsFromFile
} from './sqlService';

export class DbTreeItem extends vscode.TreeItem {
    constructor(
        public readonly label: string,
        public readonly collapsibleState: vscode.TreeItemCollapsibleState,
        public readonly itemType: 'database' | 'table' | 'message',
        public readonly dbConfig?: NamedSqlConfig,
        public readonly tableName?: string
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

    constructor(private context: vscode.ExtensionContext) {}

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

    async getChildren(element?: DbTreeItem): Promise<DbTreeItem[]> {
        // Cấp 1: Danh sách Database
        if (!element) {
            const configs = loadConfigsFromFile();
            if (configs.length === 0) {
                return [
                    new DbTreeItem(
                        'Chưa có dbconfig.json (Chạy lệnh Read Table để tạo mẫu)',
                        vscode.TreeItemCollapsibleState.None,
                        'message'
                    )
                ];
            }

            const items: DbTreeItem[] = [];

            // Nếu đang lọc, hiển thị thêm 1 dòng thông báo từ khóa ở trên cùng
            if (this.filterText) {
                const filterBanner = new DbTreeItem(
                    `Đang lọc: "${this.filterText}" (Bấm nút Xóa bộ lọc để hủy)`,
                    vscode.TreeItemCollapsibleState.None,
                    'message'
                );
                filterBanner.iconPath = new vscode.ThemeIcon('filter-filled');
                items.push(filterBanner);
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
