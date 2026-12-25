import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';

export class FileTreeItem extends vscode.TreeItem {
    constructor(
        public readonly label: string,
        public readonly fullPath: string,
        public readonly isDirectory: boolean
    ) {
        super(
            label,
            isDirectory
                ? vscode.TreeItemCollapsibleState.Collapsed
                : vscode.TreeItemCollapsibleState.None
        );

        this.resourceUri = vscode.Uri.file(fullPath);
        this.tooltip = fullPath;

        if (isDirectory) {
            this.contextValue = 'folderItem';
            this.iconPath = vscode.ThemeIcon.Folder;
        } else {
            this.contextValue = 'fileItem';
            this.iconPath = vscode.ThemeIcon.File;
            // Mở file trực tiếp trong trình soạn thảo VS Code khi click vào
            this.command = {
                command: 'vscode.open',
                title: 'Mở tệp',
                arguments: [this.resourceUri]
            };
        }
    }
}

export class SqlFileTreeProvider implements vscode.TreeDataProvider<FileTreeItem> {
    private _onDidChangeTreeData = new vscode.EventEmitter<FileTreeItem | undefined | void>();
    readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

    constructor(private context: vscode.ExtensionContext) {}

    /**
     * Xác định thư mục gốc quản lý file:
     * - Ưu tiên thư mục Workspace đang mở
     * - Nếu không mở thư mục nào -> tự tạo thư mục lưu trữ chung của Extension (globalStorageUri)
     */
    getRootFolderPath(): string {
        const workspaceFolders = vscode.workspace.workspaceFolders;
        if (workspaceFolders && workspaceFolders.length > 0) {
            return workspaceFolders[0].uri.fsPath;
        }

        const globalDir = path.join(this.context.globalStorageUri.fsPath, 'sql-scripts');
        if (!fs.existsSync(globalDir)) {
            fs.mkdirSync(globalDir, { recursive: true });
        }
        return globalDir;
    }

    refresh(): void {
        this._onDidChangeTreeData.fire();
    }

    getTreeItem(element: FileTreeItem): vscode.TreeItem {
        return element;
    }

    async getChildren(element?: FileTreeItem): Promise<FileTreeItem[]> {
        const targetDir = element ? element.fullPath : this.getRootFolderPath();

        if (!fs.existsSync(targetDir)) {
            return [];
        }

        try {
            const entries = fs.readdirSync(targetDir, { withFileTypes: true });

            // Loại bỏ các thư mục hệ thống nặng như node_modules hoặc .git
            const filtered = entries.filter(
                entry => entry.name !== 'node_modules' && entry.name !== '.git'
            );

            // Sắp xếp Thư mục lên trên, File xuống dưới theo bảng chữ cái
            // Sắp xếp Thư mục lên trên, File xuống dưới theo bảng chữ cái
            filtered.sort((a, b) => {
                if (a.isDirectory() && !b.isDirectory()) {
                    return -1;
                }
                if (!a.isDirectory() && b.isDirectory()) {
                    return 1;
                }
                return a.name.localeCompare(b.name);
            });

            return filtered.map(
                entry =>
                    new FileTreeItem(
                        entry.name,
                        path.join(targetDir, entry.name),
                        entry.isDirectory()
                    )
            );
        } catch (err: any) {
            vscode.window.showErrorMessage(`Lỗi đọc thư mục: ${err.message}`);
            return [];
        }
    }
}
