
import * as vscode from 'vscode';

import type { NamedSqlConfig } from './types';

import {
    getConnectionKey,
    isPoolConnected
} from './connectionPool';

/**
 * Đọc danh sách cấu hình SQL Server
 * từ VS Code Settings.
 */
export function loadConfigsFromFile(): NamedSqlConfig[] {
    const config = vscode.workspace.getConfiguration('sql-table-reader');

    const connections = config.get<NamedSqlConfig[]>(
        'connections',
        []
    );

    return Array.isArray(connections)
        ? connections
        : [];
}

/**
 * Kiểm tra cấu hình mẫu mặc định.
 */
function isDefaultSampleConfig(
    configs: NamedSqlConfig[]
): boolean {
    return (
        configs.length === 1 &&
        configs[0].database === 'YourDatabaseName' &&
        configs[0].password === 'YourPassword123'
    );
}

/**
 * Mở VS Code Settings khi chưa có cấu hình kết nối.
 */
async function openConnectionSettings(): Promise<void> {
    await vscode.commands.executeCommand(
        'workbench.action.openSettings',
        'sql-table-reader.connections'
    );
}

/**
 * Chọn cấu hình SQL Server.
 */
export async function selectDatabaseConfig():
    Promise<NamedSqlConfig | undefined> {

    const configs = loadConfigsFromFile();

    if (
        configs.length === 0 ||
        isDefaultSampleConfig(configs)
    ) {
        const action = await vscode.window.showInformationMessage(
            'Chưa có cấu hình kết nối SQL Server trong Settings. Bạn có muốn mở Settings để thiết lập ngay không?',
            'Mở Settings (JSON)'
        );

        if (action === 'Mở Settings (JSON)') {
            await openConnectionSettings();
        }

        return undefined;
    }

    if (configs.length === 1) {
        return configs[0];
    }

    const selectedItem = await vscode.window.showQuickPick(
        configs.map(cfg => {
            const connected = isPoolConnected(cfg);

            return {
                label: `$(database) ${cfg.name || cfg.database}`,
                description: `${cfg.server} • ${cfg.database} ${
                    connected ? '🟢 (Đang kết nối)' : ''
                }`,
                detail: `User: ${cfg.user}`,
                config: cfg,
                connectionKey: getConnectionKey(cfg)
            };
        }),
        {
            placeHolder: 'Chọn kết nối SQL Server...',
            matchOnDescription: true
        }
    );

    return selectedItem?.config;
}
