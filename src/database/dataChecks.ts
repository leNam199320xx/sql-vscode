import * as vscode from 'vscode';
import * as sql from 'mssql';

import type { NamedSqlConfig } from './types';
import { getConnectionKey, getOrCreatePool } from './connectionPool';

export const DATA_CHECKS_FILE = 'sql-data-checks.json';

export interface DataCheckDefinition {
    name: string;
    database: string;
    query: string;
}

export interface DataCheckTarget {
    database: string;
    table: string;
    connection?: string;
    checks: DataCheckDefinition[];
}

export interface DataCheckDocument {
    version: 1;
    targets: DataCheckTarget[];
}

export interface DataCheckResult {
    name: string;
    value: number;
    success: boolean;
}

export interface DataCheckRunResult {
    date: string;
    success: boolean;
    results: DataCheckResult[];
}

let globalStorageUri: vscode.Uri | undefined;

export function initDataChecks(context: vscode.ExtensionContext): void {
    globalStorageUri = context.globalStorageUri;
}

function getConfigUri(): vscode.Uri {
    const activeUri = vscode.window.activeTextEditor?.document.uri;
    const activeWorkspace = activeUri
        ? vscode.workspace.getWorkspaceFolder(activeUri)
        : undefined;
    const workspace = activeWorkspace ?? vscode.workspace.workspaceFolders?.[0];

    if (workspace) {
        return vscode.Uri.joinPath(workspace.uri, DATA_CHECKS_FILE);
    }

    if (!globalStorageUri) {
        throw new Error('Kho lưu trữ kiểm tra dữ liệu chưa được khởi tạo.');
    }

    return vscode.Uri.joinPath(globalStorageUri, DATA_CHECKS_FILE);
}

function normalizeIdentifier(value: string): string {
    return value
        .trim()
        .replace(/\s*\.\s*/g, '.')
        .replace(/[\[\]]/g, '')
        .toLowerCase();
}

function connectionMatches(value: string, config: NamedSqlConfig): boolean {
    return (
        value === '*' ||
        value === config.name ||
        value === config.database ||
        value === getConnectionKey(config)
    );
}

function parseDocument(text: string): DataCheckDocument {
    let data: unknown;

    try {
        data = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch (error) {
        throw new Error(
            `Không thể parse ${DATA_CHECKS_FILE}: ${
                error instanceof Error ? error.message : String(error)
            }`
        );
    }

    if (
        !data ||
        typeof data !== 'object' ||
        Array.isArray(data)
    ) {
        throw new Error('Nội dung cấu hình kiểm tra phải là JSON object.');
    }

    const raw = data as Record<string, unknown>;
    if (raw.version !== 1 || !Array.isArray(raw.targets)) {
        throw new Error('File kiểm tra yêu cầu "version": 1 và "targets": [].');
    }

    const targets = raw.targets.map((item, targetIndex) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
            throw new Error(`targets[${targetIndex}] không hợp lệ.`);
        }

        const target = item as Record<string, unknown>;
        if (
            typeof target.database !== 'string' ||
            !target.database.trim() ||
            typeof target.table !== 'string' ||
            !target.table.trim()
        ) {
            throw new Error(
                `targets[${targetIndex}] yêu cầu database và table.`
            );
        }

        if (
            target.connection !== undefined &&
            (typeof target.connection !== 'string' || !target.connection.trim())
        ) {
            throw new Error(
                `targets[${targetIndex}].connection phải là string.`
            );
        }

        if (!Array.isArray(target.checks) || target.checks.length === 0) {
            throw new Error(
                `targets[${targetIndex}].checks phải có ít nhất một phần tử.`
            );
        }

        const checks = target.checks.map((item, checkIndex) => {
            if (!item || typeof item !== 'object' || Array.isArray(item)) {
                throw new Error(
                    `targets[${targetIndex}].checks[${checkIndex}] không hợp lệ.`
                );
            }

            const check = item as Record<string, unknown>;
            if (
                typeof check.name !== 'string' ||
                !check.name.trim() ||
                typeof check.database !== 'string' ||
                !check.database.trim() ||
                typeof check.query !== 'string' ||
                !check.query.trim()
            ) {
                throw new Error(
                    `targets[${targetIndex}].checks[${checkIndex}] yêu cầu name, database và query.`
                );
            }

            return {
                name: check.name.trim(),
                database: check.database.trim(),
                query: check.query.trim()
            };
        });

        return {
            database: (target.database as string).trim(),
            table: (target.table as string).trim(),
            connection: typeof target.connection === 'string'
                ? target.connection.trim()
                : undefined,
            checks
        };
    });

    return { version: 1, targets };
}

async function loadDocument(): Promise<DataCheckDocument> {
    const uri = getConfigUri();

    try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        return parseDocument(Buffer.from(bytes).toString('utf8'));
    } catch (error) {
        if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') {
            return { version: 1, targets: [] };
        }
        throw error;
    }
}

export async function findDataChecks(
    config: NamedSqlConfig,
    tableName: string
): Promise<DataCheckDefinition[]> {
    const document = await loadDocument();
    const database = String(config.database ?? '');
    const normalizedTable = normalizeIdentifier(tableName);

    const matches = document.targets.filter(item =>
        normalizeIdentifier(item.database) === normalizeIdentifier(database) &&
        normalizeIdentifier(item.table) === normalizedTable &&
        (
            !item.connection ||
            connectionMatches(item.connection, config)
        )
    );
    const connectionName = config.name || database;
    const target =
        matches.find(item =>
            item.connection === connectionName ||
            item.connection === getConnectionKey(config)
        ) ??
        matches.find(item => !item.connection || item.connection === '*');

    return target?.checks ?? [];
}

export function getTodayKey(): string {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

export function parseDataCheckDate(input: string): string | undefined {
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(input.trim());
    if (!match) {
        return undefined;
    }

    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);
    const parsed = new Date(year, month - 1, day);

    if (
        parsed.getFullYear() !== year ||
        parsed.getMonth() !== month - 1 ||
        parsed.getDate() !== day
    ) {
        return undefined;
    }

    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function quoteDatabaseName(database: string): string {
    const clean = database.trim().replace(/[\[\]]/g, '');
    if (!clean) {
        throw new Error('Database của check không được để trống.');
    }
    return `[${clean.replace(/]/g, ']]')}]`;
}

export async function runDataChecks(
    config: NamedSqlConfig,
    tableName: string,
    selectedDate?: string
): Promise<DataCheckRunResult> {
    const checks = await findDataChecks(config, tableName);
    if (checks.length === 0) {
        throw new Error(
            `Chưa cấu hình kiểm tra cho ${String(config.database ?? '')}.${tableName} trong ${DATA_CHECKS_FILE}.`
        );
    }

    const pool = await getOrCreatePool(config);
    const results: DataCheckResult[] = [];

    for (const check of checks) {
        const request = pool.request();
        const dateDeclaration = selectedDate
            ? 'DECLARE @today date = @selectedDate;'
            : 'DECLARE @today date = CAST(GETDATE() AS date);';
        if (selectedDate) {
            const [year, month, day] = selectedDate.split('-').map(Number);
            request.input(
                'selectedDate',
                sql.Date,
                new Date(year, month - 1, day)
            );
        }

        const response = await request.query(`
USE ${quoteDatabaseName(check.database)};
${dateDeclaration}
DECLARE @tomorrow date = DATEADD(day, 1, @today);
${check.query}`);
        const row = response.recordset?.[0];
        const rawValue = row
            ? Object.values(row)[0]
            : undefined;
        const value = Number(rawValue);

        if (
            rawValue === null ||
            rawValue === undefined ||
            !Number.isFinite(value)
        ) {
            throw new Error(
                `Check "${check.name}" phải trả về một giá trị số ở cột đầu tiên.`
            );
        }

        results.push({
            name: check.name,
            value,
            success: value > 0
        });
    }

    return {
        date: selectedDate ?? getTodayKey(),
        success: results.every(result => result.success),
        results
    };
}

export async function openDataChecksFile(): Promise<void> {
    const uri = getConfigUri();

    if (!vscode.workspace.workspaceFolders?.length && globalStorageUri) {
        await vscode.workspace.fs.createDirectory(globalStorageUri);
    }

    try {
        await vscode.workspace.fs.stat(uri);
    } catch (error) {
        if (!(error instanceof vscode.FileSystemError && error.code === 'FileNotFound')) {
            throw error;
        }

        const sample: DataCheckDocument = {
            version: 1,
            targets: [
                {
                    database: 'MyDatabase',
                    table: 'dbo.TargetTable',
                    connection: 'Local Dev',
                    checks: [
                        {
                            name: 'Nguồn A',
                            database: 'SourceDbA',
                            query: `SELECT COUNT_BIG(*)
FROM dbo.SourceLog
WHERE SourceName = 'A'
  AND LogDate >= @today
  AND LogDate < @tomorrow
  AND IsSuccess = 1`
                        },
                        {
                            name: 'Nguồn B',
                            database: 'SourceDbB',
                            query: `SELECT COUNT_BIG(*)
FROM dbo.SourceLog
WHERE SourceName = 'B'
  AND LogDate >= @today
  AND LogDate < @tomorrow
  AND IsSuccess = 1`
                        }
                    ]
                }
            ]
        };

        await vscode.workspace.fs.writeFile(
            uri,
            Buffer.from(JSON.stringify(sample, null, 2), 'utf8')
        );
    }

    const document = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(document);
}

export function registerDataCheckCommands(
    context: vscode.ExtensionContext
): void {
    initDataChecks(context);
    context.subscriptions.push(
        vscode.commands.registerCommand(
            'sql-table-reader.openDataChecks',
            openDataChecksFile
        )
    );
}
