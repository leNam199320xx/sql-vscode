import * as vscode from 'vscode';

import type { NamedSqlConfig } from './types';
import {
    fetchDatabaseList,
    fetchTableListInDatabase,
    fetchTableSchema
} from '../sqlService';
import { getConnectionKey, withDatabase } from './connectionPool';
import { loadConfigsFromFile } from './configService';
import {
    loadDisplayLabels,
    resolveDisplayLabels,
    setColumnVirtualJoin,
    type VirtualJoinConfig
} from './displayLabels';
import { hydrateVirtualJoins } from './virtualJoins';

export interface VirtualJoinWizardResult {
    virtualJoin: VirtualJoinConfig;
    resolved: Record<string, string>;
}

export async function configureVirtualJoin(
    config: NamedSqlConfig,
    sourceTable: string,
    sourceColumn: string,
    values: unknown[]
): Promise<VirtualJoinWizardResult | undefined> {
    const current = resolveDisplayLabels(
        await loadDisplayLabels(config),
        sourceTable
    ).columns[sourceColumn.toLowerCase()]?.virtualJoin;

    const availableConnections = [config, ...loadConfigsFromFile()];
    const uniqueConnections = [...new Map(availableConnections.map(connection => [getConnectionKey(connection), connection])).values()];
    const selectedConnection = await vscode.window.showQuickPick(uniqueConnections.map(connection => ({
        label: `$(database) ${connection.name || connection.database || connection.server}`,
        description: `${connection.provider ?? 'mssql'} · ${connection.server ?? connection.database ?? ''} · ${connection.database ?? ''}`,
        detail: connection.user ? `User: ${connection.user}` : 'Local database',
        connection
    })), {
        title: `Cấu hình join ảo cho ${sourceTable}.${sourceColumn}`,
        placeHolder: '1/5: Chọn connection chứa bảng đích',
        matchOnDescription: true
    });
    if (!selectedConnection) return undefined;

    const selectedTargetBase = selectedConnection.connection;
    const selectedTargetConnection = await withDatabase(selectedTargetBase, selectedTargetBase.database ?? '');
    const databases = await fetchDatabaseList(selectedTargetConnection);
    const databaseOptions = databases.length > 0 ? databases : (selectedTargetConnection.database ? [selectedTargetConnection.database] : []);
    const database = await vscode.window.showQuickPick(databaseOptions, {
        title: `Target: ${selectedTargetConnection.name || selectedTargetConnection.database}`,
        placeHolder: '2/5: Chọn database chứa bảng đích',
        matchOnDescription: true
    });
    if (!database) return undefined;

    const targetConnection = getConnectionKey(selectedTargetBase);
    const targetConfig = await withDatabase(selectedTargetBase, database);
    const tables = await fetchTableListInDatabase(targetConfig, database);
    const table = await vscode.window.showQuickPick(tables, {
        title: `Join ${sourceColumn} đến database ${database}`,
        placeHolder: '3/5: Chọn bảng đích',
        matchOnDescription: true
    });
    if (!table) {
        return undefined;
    }

    const columns = await fetchTableSchema(targetConfig, table).then(schema =>
        schema.map(column => ({ name: column.columnName, dataType: column.dataType }))
    );
    const joinColumn = await vscode.window.showQuickPick(
        columns.map(column => ({
            label: column.name,
            description: column.dataType,
            value: column.name
        })),
        {
            title: `${database}.${table}`,
            placeHolder:
                `4/5: Chọn cột khóa nối với ${sourceColumn}`
        }
    );
    if (!joinColumn) {
        return undefined;
    }

    const displayColumn = await vscode.window.showQuickPick(
        [
            {
                label: `$(key) ${joinColumn.value}`,
                description: 'Hiển thị chính cột khóa',
                value: joinColumn.value
            },
            ...columns
                .filter(column => column.name !== joinColumn.value)
                .map(column => ({
                    label: column.name,
                    description: column.dataType,
                    value: column.name
                }))
        ],
        {
            title: `Nhãn hiển thị cho ${sourceColumn}`,
            placeHolder:
                '5/5: Chọn cột dùng làm tên hiển thị'
        }
    );
    if (!displayColumn) {
        return undefined;
    }

    const virtualJoin: VirtualJoinConfig = {
        table,
        database,
        column: joinColumn.value,
        displayColumn: displayColumn.value,
        targetConnection
    };

    await setColumnVirtualJoin(
        config,
        sourceTable,
        sourceColumn,
        virtualJoin
    );

    const labels = await loadDisplayLabels(config);
    const hydrated = await hydrateVirtualJoins(
        config,
        labels,
        sourceTable,
        values.map(value => ({ [sourceColumn]: value })),
        { forceReloadColumn: sourceColumn }
    );
    const resolved = resolveDisplayLabels(
        hydrated,
        sourceTable
    ).columns[sourceColumn.toLowerCase()]?.resolvedValues ?? {};

    if (current) {
        vscode.window.showInformationMessage(
            `Đã cập nhật join ảo của ${sourceColumn}.`
        );
    } else {
        vscode.window.showInformationMessage(
            `Đã cấu hình join ảo cho ${sourceColumn}.`
        );
    }

    return { virtualJoin, resolved };
}
