import * as vscode from 'vscode';
import * as path from 'node:path';
import { encryptData, decryptData } from '../security/securityService';
import { getSqlExtensionSettings } from '../settings/sqlExtensionSettings';

let resultsRoot: vscode.Uri | undefined;
let lastStorageWarningAt = 0;

export function initializeScheduleResultStore(context: vscode.ExtensionContext): void {
    resultsRoot = vscode.Uri.joinPath(context.globalStorageUri, 'schedule-results');
    void migrateLegacyResultFiles(resultsRoot).catch(error => {
        console.error('[SQL Schedule] Không thể mã hóa các file kết quả cũ:', error);
    });
}

async function migrateLegacyResultFiles(root: vscode.Uri): Promise<void> {
    const visit = async (folder: vscode.Uri): Promise<void> => {
        let entries: [string, vscode.FileType][];
        try { entries = await vscode.workspace.fs.readDirectory(folder); } catch { return; }
        for (const [name, type] of entries) {
            const uri = vscode.Uri.joinPath(folder, name);
            if (type === vscode.FileType.Directory) {
                await visit(uri);
            } else if (type === vscode.FileType.File && name.toLowerCase().endsWith('.json')) {
                const plain = await vscode.workspace.fs.readFile(uri);
                const encrypted = await encryptData(Buffer.from(plain).toString('utf8'));
                const encryptedUri = vscode.Uri.file(uri.fsPath.replace(/\.json$/i, '.enc'));
                await vscode.workspace.fs.writeFile(encryptedUri, encrypted);
                await vscode.workspace.fs.delete(uri);
            }
        }
    };
    await visit(root);
}

export async function saveScheduleResult(scheduleName: string, runId: string, payload: Record<string, unknown>): Promise<string> {
    if (!resultsRoot) throw new Error('Schedule result storage chưa được khởi tạo.');
    const safeName = scheduleName.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 80) || 'Schedule';
    const date = new Date().toISOString().slice(0, 10);
    const folder = vscode.Uri.joinPath(resultsRoot, safeName, date);
    await vscode.workspace.fs.createDirectory(folder);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = vscode.Uri.joinPath(folder, stamp + '_' + runId + '.enc');
    const serialized = JSON.stringify(payload, (_key, value) => typeof value === 'bigint' ? value.toString() : value, 2);
    await vscode.workspace.fs.writeFile(file, await encryptData(serialized));
    if (getSqlExtensionSettings().scheduleAutoCleanup) await cleanupScheduleResults();
    await warnIfStorageHigh();
    return file.fsPath;
}

export async function openScheduleResult(filePath: string): Promise<void> {
    if (!filePath) return;
    const uri = vscode.Uri.file(filePath);
    const encrypted = await vscode.workspace.fs.readFile(uri);
    const plainText = await decryptData(Buffer.from(encrypted));
    // Open decrypted content in an untitled in-memory document; never write plaintext to disk.
    const document = await vscode.workspace.openTextDocument({ language: 'json', content: plainText });
    await vscode.window.showTextDocument(document, { preview: false });
}

interface StoredResultFile {
    uri: vscode.Uri;
    size: number;
    mtime: number;
    scheduleFolder: string;
}

async function listStoredResults(): Promise<StoredResultFile[]> {
    if (!resultsRoot) return [];
    const files: StoredResultFile[] = [];
    const visit = async (folder: vscode.Uri, relativeParts: string[]): Promise<void> => {
        let entries: [string, vscode.FileType][];
        try { entries = await vscode.workspace.fs.readDirectory(folder); } catch { return; }
        for (const [name, type] of entries) {
            const uri = vscode.Uri.joinPath(folder, name);
            if (type === vscode.FileType.Directory) {
                await visit(uri, [...relativeParts, name]);
            } else if (type === vscode.FileType.File && name.toLowerCase().endsWith('.enc')) {
                try {
                    const stat = await vscode.workspace.fs.stat(uri);
                    files.push({
                        uri,
                        size: stat.size,
                        mtime: stat.mtime,
                        scheduleFolder: relativeParts[0] ?? ''
                    });
                } catch { /* Ignore files removed during enumeration. */ }
            }
        }
    };
    await visit(resultsRoot, []);
    return files;
}

export async function getScheduleStorageStats(): Promise<{ fileCount: number; totalBytes: number; scheduleCount: number }> {
    const files = await listStoredResults();
    return {
        fileCount: files.length,
        totalBytes: files.reduce((sum, file) => sum + file.size, 0),
        scheduleCount: new Set(files.map(file => file.scheduleFolder)).size
    };
}

export async function cleanupScheduleResults(): Promise<{ deletedFiles: number; freedBytes: number; remainingBytes: number }> {
    const settings = getSqlExtensionSettings();
    const files = (await listStoredResults()).sort((a, b) => b.mtime - a.mtime);
    const keep = new Set<StoredResultFile>();
    const perSchedule = new Map<string, number>();
    const maxAge = Date.now() - settings.scheduleRetentionDays * 24 * 60 * 60 * 1000;
    const maxBytes = settings.scheduleMaxStorageMb * 1024 * 1024;
    let totalBytes = files.reduce((sum, file) => sum + file.size, 0);
    let deletedFiles = 0;
    let freedBytes = 0;

    for (const file of files) {
        const count = perSchedule.get(file.scheduleFolder) ?? 0;
        const overRunLimit = count >= settings.scheduleMaxRunsPerSchedule;
        const expired = file.mtime < maxAge;
        if (expired || overRunLimit) {
            try {
                await vscode.workspace.fs.delete(file.uri);
                totalBytes -= file.size;
                freedBytes += file.size;
                deletedFiles++;
            } catch { /* Keep accounting conservative if deletion fails. */ }
            continue;
        }
        perSchedule.set(file.scheduleFolder, count + 1);
        keep.add(file);
    }

    if (totalBytes > maxBytes) {
        for (const file of [...keep].sort((a, b) => a.mtime - b.mtime)) {
            if (totalBytes <= maxBytes) break;
            try {
                await vscode.workspace.fs.delete(file.uri);
                totalBytes -= file.size;
                freedBytes += file.size;
                deletedFiles++;
            } catch { /* Keep accounting conservative if deletion fails. */ }
        }
    }

    return { deletedFiles, freedBytes, remainingBytes: totalBytes };
}

/** Delete only result files recorded by Schedule history; paths are restricted to this extension's result folder. */
export async function deleteScheduleResultFiles(filePaths: string[]): Promise<number> {
    if (!resultsRoot || !filePaths.length) return 0;
    const root = resultsRoot.fsPath.replace(/[\\\\/]+$/, '') + path.sep;
    let deleted = 0;
    for (const filePath of new Set(filePaths)) {
        const normalized = vscode.Uri.file(filePath).fsPath;
        if (!normalized.toLowerCase().startsWith(root.toLowerCase()) || !normalized.toLowerCase().endsWith('.enc')) continue;
        try {
            await vscode.workspace.fs.delete(vscode.Uri.file(normalized));
            deleted++;
        } catch { /* File may already have been removed by retention cleanup. */ }
    }
    return deleted;
}

async function warnIfStorageHigh(): Promise<void> {
    const settings = getSqlExtensionSettings();
    const stats = await getScheduleStorageStats();
    const limit = settings.scheduleMaxStorageMb * 1024 * 1024;
    const percent = limit > 0 ? stats.totalBytes / limit * 100 : 0;
    if (percent < settings.scheduleWarningPercent || Date.now() - lastStorageWarningAt < 60 * 60 * 1000) return;
    lastStorageWarningAt = Date.now();
    void vscode.window.showWarningMessage(
        `SQL Schedule đang sử dụng ${percent.toFixed(0)}% dung lượng lưu trữ (${(stats.totalBytes / 1048576).toFixed(1)} / ${settings.scheduleMaxStorageMb} MB). Hãy mở SQL Extension Settings để quản lý dữ liệu.`,
        'Mở Settings'
    ).then(action => {
        if (action === 'Mở Settings') void vscode.commands.executeCommand('sql-table-reader.openExtensionSettings');
    });
}

/** Remove every encrypted Schedule result, including files no longer present in capped history. */
export async function deleteAllScheduleResults(): Promise<number> {
    const files = await listStoredResults();
    let deleted = 0;
    for (const file of files) {
        try {
            await vscode.workspace.fs.delete(file.uri);
            deleted++;
        } catch { /* Continue deleting remaining files. */ }
    }
    return deleted;
}
