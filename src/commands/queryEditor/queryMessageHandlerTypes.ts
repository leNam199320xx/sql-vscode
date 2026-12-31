import * as vscode from 'vscode';
import type { ColumnSchema } from '../../sqlService';
import type { QueryEditorRunner } from './queryEditorRunner';
import type { ResultSetSaveHandler } from './resultSetSaveHandler';
import type { QueryExportHandler } from './queryExportHandler';

export interface QueryMessageHandlerOptions {
    panel: vscode.WebviewPanel;
    subscriptions: {
        push(disposable: vscode.Disposable): number;
    };
    runner: QueryEditorRunner;
    saveHandler: ResultSetSaveHandler;
    exportHandler: QueryExportHandler;
    saveSqlFile: (sql: string) => Promise<void>;
    createTableScript: (schema: string, table: string) => Promise<string>;
    getTableSchemas: (
        tableNames: string[]
    ) => Promise<Record<string, ColumnSchema[]>>;
    openVirtualJoin: (target: {
        database: string;
        targetConnection?: string;
        table: string;
        column: string;
        value: string;
    }) => Promise<void>;
    configureVirtualJoin: (target: {
        table: string;
        column: string;
        values: unknown[];
    }) => Promise<
        | {
            virtualJoin: {
                table: string;
                database?: string;
                targetConnection?: string;
                column?: string;
                displayColumn?: string;
            };
            resolved: Record<string, string>;
        }
        | undefined
    >;
    editColumnLabel: (target: {
        table: string;
        column: string;
    }) => Promise<string | undefined>;
    editGlobalValueLabel: (value: string) => Promise<string | undefined>;
    editColumnOptions: (target: {
        table: string;
        column: string;
    }) => Promise<{ options: Array<{ value: string | number | boolean; label: string }>; allowNull: boolean } | undefined>;
    editValueLabel: (target: {
        table: string;
        column: string;
        value: string;
    }) => Promise<string | undefined>;
    reloadVirtualJoin: (target: {
        table: string;
        column: string;
        values: unknown[];
    }) => Promise<Record<string, string>>;
}
