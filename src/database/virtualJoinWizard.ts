import * as vscode from 'vscode';

import type { NamedSqlConfig } from './types';
import {
    fetchDatabaseList,
    fetchTableListInDatabase,
    fetchTableSchema
} from '../sqlService';
import { withDatabase } from './connectionPool';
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

    const databases = await fetchDatabaseList(config);
    const database = await vscode.window.showQuickPick(databases, {
        title: `Cấu hình join ảo cho ${sourceTable}.${sourceColumn}`,
        placeHolder: '1/4: Chọn database chứa bảng đích',
        matchOnDescription: true
    });
    if (!database) {
        return undefined;
    }

    const targetConfig = database === config.database ? config : await withDatabase(config, database);
    const tables = await fetchTableListInDatabase(targetConfig, database);
    const table = await vscode.window.showQuickPick(tables, {
        title: `Join ${sourceColumn} đến database ${database}`,
        placeHolder: '2/4: Chọn bảng đích',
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
                `3/4: Chọn cột khóa nối với ${sourceColumn}`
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
                '4/4: Chọn cột dùng làm tên hiển thị'
        }
    );
    if (!displayColumn) {
        return undefined;
    }

    const virtualJoin: VirtualJoinConfig = {
        table,
        database,
        column: joinColumn.value,
        displayColumn: displayColumn.value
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
