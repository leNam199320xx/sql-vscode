import * as vscode from 'vscode';
import { randomBytes, createCipheriv, createDecipheriv } from 'crypto';

const DATA_KEY = 'sql-table-reader.dataEncryptionKey.v1';
let secrets: vscode.SecretStorage | undefined;

export function initializeSecurity(context: vscode.ExtensionContext): void {
    secrets = context.secrets;
}

async function getDataKey(): Promise<Buffer> {
    if (!secrets) throw new Error('Security storage chưa được khởi tạo.');
    let encoded = await secrets.get(DATA_KEY);
    if (!encoded) {
        const key = randomBytes(32);
        encoded = key.toString('base64');
        await secrets.store(DATA_KEY, encoded);
    }
    const key = Buffer.from(encoded, 'base64');
    if (key.length !== 32) throw new Error('Encryption key không hợp lệ. Không thể giải mã dữ liệu.');
    return key;
}

export async function encryptData(plainText: string): Promise<Buffer> {
    const key = await getDataKey();
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([Buffer.from('SQLVSC1'), iv, tag, encrypted]);
}

export async function decryptData(payload: Buffer): Promise<string> {
    if (payload.length < 35 || payload.subarray(0, 7).toString('utf8') !== 'SQLVSC1') {
        throw new Error('File không đúng định dạng mã hóa SQL VS Code hoặc đã bị hỏng.');
    }
    const key = await getDataKey();
    const iv = payload.subarray(7, 19);
    const tag = payload.subarray(19, 35);
    const ciphertext = payload.subarray(35);
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

/** Move legacy plaintext connection passwords from settings into VS Code SecretStorage. */
export async function migrateConnectionPasswords(): Promise<void> {
    if (!secrets) throw new Error('SecretStorage chưa được khởi tạo.');
    const config = vscode.workspace.getConfiguration('sql-table-reader');
    const inspected = config.inspect<Record<string, any>[]>('connections');
    if (!inspected) return;

    const { getConnectionKey } = await import('../database/connectionPool.js');
    const targets: Array<{ value: Record<string, any>[] | undefined; target: vscode.ConfigurationTarget }> = [
        { value: inspected.globalValue, target: vscode.ConfigurationTarget.Global },
        { value: inspected.workspaceValue, target: vscode.ConfigurationTarget.Workspace },
        { value: inspected.workspaceFolderValue, target: vscode.ConfigurationTarget.WorkspaceFolder }
    ];

    for (const entry of targets) {
        if (!Array.isArray(entry.value) || !entry.value.some(item => typeof item.password === 'string' && item.password.length)) continue;
        const updated = entry.value.map(item => ({ ...item }));
        for (const item of updated) {
            if (typeof item.password !== 'string' || !item.password.length) continue;
            const key = 'sql-table-reader.password:' + getConnectionKey(item as any);
            await secrets.store(key, item.password);
            delete item.password;
        }
        await config.update('connections', updated, entry.target);
    }
}
