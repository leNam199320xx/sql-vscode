import * as vscode from 'vscode';

let fileCommandsRegistered = false;
import * as fs from 'fs';
import * as path from 'path';
import { SqlFileTreeProvider, FileTreeItem } from '../fileTreeProvider';
import { selectDatabaseConfig, getOrCreatePool } from '../sqlService';
import { openCustomQueryEditor } from './queryEditorPanel';

export function registerFileCommands(context: vscode.ExtensionContext) {
    if (fileCommandsRegistered) {
        return;
    }
    fileCommandsRegistered = true;

    const fileTreeProvider = new SqlFileTreeProvider(context);
    const fileTreeRegistration = vscode.window.registerTreeDataProvider('sqlFilesView', fileTreeProvider);

    // 1. Tạo File mới (.sql)
    const createFileCmd = vscode.commands.registerCommand(
        'sql-table-reader.createSqlFile',
        async (targetItem?: FileTreeItem) => {
            const baseDir = targetItem?.isDirectory
                ? targetItem.fullPath
                : fileTreeProvider.getRootFolderPath();

            const fileName = await vscode.window.showInputBox({
                prompt: 'Nhập tên tệp mới (mặc định đuôi .sql nếu không nhập đuôi)',
                placeHolder: 'truy_van_bao_cao.sql'
            });

            if (!fileName) {
                return;
            }

            const finalName = fileName.includes('.') ? fileName : `${fileName}.sql`;
            const fullPath = path.join(baseDir, finalName);

            if (fs.existsSync(fullPath)) {
                vscode.window.showErrorMessage(`Tệp "${finalName}" đã tồn tại!`);
                return;
            }

            fs.writeFileSync(fullPath, '-- Viết câu lệnh SQL của bạn tại đây\n', 'utf8');
            fileTreeProvider.refresh();

            const doc = await vscode.workspace.openTextDocument(fullPath);
            await vscode.window.showTextDocument(doc);
        }
    );

    // 2. Tạo Thư mục mới
    const createFolderCmd = vscode.commands.registerCommand(
        'sql-table-reader.createSqlFolder',
        async (targetItem?: FileTreeItem) => {
            const baseDir = targetItem?.isDirectory
                ? targetItem.fullPath
                : fileTreeProvider.getRootFolderPath();

            const folderName = await vscode.window.showInputBox({
                prompt: 'Nhập tên thư mục mới',
                placeHolder: 'BaoCaoThang'
            });

            if (!folderName) {
                return;
            }

            const fullPath = path.join(baseDir, folderName);
            if (fs.existsSync(fullPath)) {
                vscode.window.showErrorMessage(`Thư mục "${folderName}" đã tồn tại!`);
                return;
            }

            fs.mkdirSync(fullPath, { recursive: true });
            fileTreeProvider.refresh();
        }
    );

    // 3. Đổi tên File hoặc Thư mục
    const renameFileItemCmd = vscode.commands.registerCommand(
        'sql-table-reader.renameFileItem',
        async (item: FileTreeItem) => {
            if (!item) {
                return;
            }

            const newName = await vscode.window.showInputBox({
                prompt: `Đổi tên "${item.label}" thành:`,
                value: item.label
            });

            if (!newName || newName === item.label) {
                return;
            }

            const newPath = path.join(path.dirname(item.fullPath), newName);
            if (fs.existsSync(newPath)) {
                vscode.window.showErrorMessage(`Tên "${newName}" đã tồn tại!`);
                return;
            }

            fs.renameSync(item.fullPath, newPath);
            fileTreeProvider.refresh();
        }
    );

    // 4. Xóa File hoặc Thư mục
    const deleteFileItemCmd = vscode.commands.registerCommand(
        'sql-table-reader.deleteFileItem',
        async (item: FileTreeItem) => {
            if (!item) {
                return;
            }

            const confirm = await vscode.window.showWarningMessage(
                `Bạn có chắc chắn muốn xóa ${item.isDirectory ? 'thư mục' : 'tệp'} "${item.label}"?`,
                { modal: true },
                'Xóa'
            );

            if (confirm !== 'Xóa') {
                return;
            }

            fs.rmSync(item.fullPath, { recursive: true, force: true });
            fileTreeProvider.refresh();
        }
    );

    // 5. Làm mới cây thư mục
    const refreshFilesCmd = vscode.commands.registerCommand('sql-table-reader.refreshFiles', () => {
        fileTreeProvider.refresh();
    });

    // 6. Run Now: Chạy file .sql hiện tại (hoặc đoạn bôi đen) theo Kết nối & Schema tùy chọn
    const runSqlFileNowCmd = vscode.commands.registerCommand(
        'sql-table-reader.runSqlFileNow',
        async (targetItem?: any) => {
            let sqlText = '';

            // Trường hợp 1: Bấm nút Run trên thanh tiêu đề Editor (VS Code truyền vào vscode.Uri)
            if (targetItem && typeof targetItem.fsPath === 'string') {
                const editor = vscode.window.activeTextEditor;
                // Nếu đang mở chính file đó và có bôi đen đoạn code -> ưu tiên lấy đoạn bôi đen
                if (editor && editor.document.uri.fsPath === targetItem.fsPath && !editor.selection.isEmpty) {
                    sqlText = editor.document.getText(editor.selection);
                } else {
                    sqlText = fs.readFileSync(targetItem.fsPath, 'utf8');
                }
            }
            // Trường hợp 2: Bấm nút Run ngay bên cạnh tên file ở Sidebar (FileTreeItem)
            else if (targetItem && typeof targetItem.fullPath === 'string' && !targetItem.isDirectory) {
                sqlText = fs.readFileSync(targetItem.fullPath, 'utf8');
            }
            // Trường hợp 3: Gọi lệnh từ Command Palette (Ctrl + Shift + P)
            else {
                const editor = vscode.window.activeTextEditor;
                if (!editor) {
                    vscode.window.showWarningMessage('Vui lòng mở một tệp .sql để thực thi.');
                    return;
                }
                const selection = editor.selection;
                sqlText = !selection.isEmpty
                    ? editor.document.getText(selection)
                    : editor.document.getText();
            }

            if (!sqlText.trim()) {
                vscode.window.showWarningMessage('Nội dung tệp SQL đang trống.');
                return;
            }


            // Bước 1: Chọn Kết nối SQL Server
            const selectedConfig = await selectDatabaseConfig();
            if (!selectedConfig) {
                return;
            }

            // Bước 2: Chọn Schema từ Database vừa chọn
            let selectedSchema = 'dbo';
            try {
                const pool = await getOrCreatePool(selectedConfig);
                const schemaRes = await pool.request().query(`
                    SELECT DISTINCT TABLE_SCHEMA AS SchemaName
                    FROM INFORMATION_SCHEMA.TABLES
                    ORDER BY TABLE_SCHEMA
                `);

                const schemas: string[] = schemaRes.recordset.map((r: any) => r.SchemaName);
                if (!schemas.includes('dbo')) {
                    schemas.unshift('dbo');
                }

                const pickedSchema = await vscode.window.showQuickPick(
                    schemas.map(s => ({
                        label: `$(symbol-namespace) ${s}`,
                        description: s === 'dbo' ? 'Schema mặc định' : '',
                        schemaName: s
                    })),
                    {
                        placeHolder: `[${selectedConfig.name || selectedConfig.database}] Chọn Schema mặc định cho phiên chạy này...`
                    }
                );

                if (!pickedSchema) {
                    return;
                }
                selectedSchema = pickedSchema.schemaName;
            } catch (err: any) {
                vscode.window.showErrorMessage(`Lỗi kết nối SQL Server: ${err.message}`);
                return;
            }

            // Bước 3: Thay thế placeholder {{schema}} (nếu có) và chạy ngay trên Query Editor
            let finalQuery = sqlText.replace(/\{\{schema\}\}/gi, selectedSchema);
            if (selectedSchema !== 'dbo' && !finalQuery.toLowerCase().includes(`${selectedSchema.toLowerCase()}.`)) {
                finalQuery = `-- Schema ngữ cảnh: [${selectedSchema}]\n${finalQuery}`;
            }

            await openCustomQueryEditor(context, selectedConfig, finalQuery, true);
        }
    );

    context.subscriptions.push(
        fileTreeRegistration,
        createFileCmd,
        createFolderCmd,
        renameFileItemCmd,
        deleteFileItemCmd,
        refreshFilesCmd,
        runSqlFileNowCmd
    );
}
