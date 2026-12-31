import * as vscode from 'vscode';

import type { NamedSqlConfig } from './types';
import { getConnectionKey } from './connectionPool';

export const DISPLAY_LABELS_FILE = 'sql-labels.json';

export interface ColumnValueOption {
    value: string | number | boolean;
    label: string;
}

export interface ColumnDisplayLabel {
    label?: string;
    values?: Record<string, string>;
    options?: ColumnValueOption[];
    allowNull?: boolean;
    virtualJoin?: VirtualJoinConfig;
    resolvedValues?: Record<string, string>;
}

export interface VirtualJoinConfig {
    table: string;
    database?: string;
    column?: string;
    displayColumn?: string;
    /** Stable connection key for a target provider connection. */
    targetConnection?: string;
}

export interface ObjectDisplayLabel {
    name: string;
    database: string;
    connection?: string;
    objectType?: 'table' | 'view';
    columns: Record<string, ColumnDisplayLabel>;
}

export interface DisplayLabelDocument {
    version: 1;
    objects: ObjectDisplayLabel[];
    globalValues?: Record<string, string>;
    activeDatabase?: string;
}

export interface ResolvedDisplayLabels {
    columns: Record<string, ColumnDisplayLabel>;
    globalValues?: Record<string, string>;
}

const EMPTY_DOCUMENT: DisplayLabelDocument = {
    version: 1,
    objects: []
};

let globalStorageUri: vscode.Uri | undefined;

export function initDisplayLabels(context: vscode.ExtensionContext): void {
    globalStorageUri = context.globalStorageUri;
}

function getDisplayLabelsUri(): vscode.Uri {
    const activeUri = vscode.window.activeTextEditor?.document.uri;
    const activeWorkspace = activeUri
        ? vscode.workspace.getWorkspaceFolder(activeUri)
        : undefined;
    const workspace = activeWorkspace ?? vscode.workspace.workspaceFolders?.[0];

    if (workspace) {
        return vscode.Uri.joinPath(workspace.uri, DISPLAY_LABELS_FILE);
    }

    if (!globalStorageUri) {
        throw new Error('Kho lưu trữ nhãn hiển thị chưa được khởi tạo.');
    }

    return vscode.Uri.joinPath(globalStorageUri, DISPLAY_LABELS_FILE);
}

function normalizeIdentifier(value: string): string {
    return value
        .trim()
        .replace(/\s*\.\s*/g, '.')
        .replace(/[\[\]]/g, '')
        .toLowerCase();
}

function connectionMatches(value: string, config: NamedSqlConfig): boolean {
    const expected = value.trim();
    return (
        expected === '*' ||
        expected === config.name ||
        expected === config.database ||
        expected === getConnectionKey(config)
    );
}

function parseColumnLabels(
    input: unknown,
    objectName: string
): Record<string, ColumnDisplayLabel> {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw new Error(`Cấu hình columns của "${objectName}" phải là một object.`);
    }

    const result: Record<string, ColumnDisplayLabel> = {};

    for (const [columnName, rawColumn] of Object.entries(input)) {
        if (
            !columnName.trim() ||
            !rawColumn ||
            typeof rawColumn !== 'object' ||
            Array.isArray(rawColumn)
        ) {
            throw new Error(`Cấu hình cột "${columnName}" của "${objectName}" không hợp lệ.`);
        }

        const column = rawColumn as Record<string, unknown>;
        const label = column.label;
        const values = column.values;
        const virtualJoin = column.virtualJoin;
        const options = column.options;
        const allowNull = column.allowNull;

        if (label !== undefined && typeof label !== 'string') {
            throw new Error(`Nhãn của cột "${objectName}.${columnName}" phải là string.`);
        }

        if (allowNull !== undefined && typeof allowNull !== 'boolean') {
            throw new Error('allowNull của cột ' + objectName + '.' + columnName + ' phải là boolean.');
        }

        const parsedOptions: ColumnValueOption[] = [];
        if (options !== undefined) {
            if (!Array.isArray(options)) {
                throw new Error('Options của cột ' + objectName + '.' + columnName + ' phải là một array.');
            }
            for (const [optionIndex, rawOption] of options.entries()) {
                if (!rawOption || typeof rawOption !== 'object' || Array.isArray(rawOption)) {
                    throw new Error('Options[' + optionIndex + '] của ' + objectName + '.' + columnName + ' không hợp lệ.');
                }
                const option = rawOption as Record<string, unknown>;
                if (!['string', 'number', 'boolean'].includes(typeof option.value) || typeof option.label !== 'string') {
                    throw new Error('Mỗi option cần value (string/number/boolean) và label (string).');
                }
                parsedOptions.push({ value: option.value as string | number | boolean, label: option.label });
            }
        }

        const parsedValues: Record<string, string> = {};
        if (values !== undefined) {
            if (!values || typeof values !== 'object' || Array.isArray(values)) {
                throw new Error(
                    `Values của cột "${objectName}.${columnName}" phải là một object.`
                );
            }

            for (const [value, mappedLabel] of Object.entries(values)) {
                if (typeof mappedLabel !== 'string') {
                    throw new Error(
                        `Nhãn cho giá trị "${value}" của "${objectName}.${columnName}" phải là string.`
                    );
                }
                parsedValues[value] = mappedLabel;
            }
        }

        let parsedVirtualJoin: VirtualJoinConfig | undefined;
        if (virtualJoin !== undefined) {
            if (
                !virtualJoin ||
                typeof virtualJoin !== 'object' ||
                Array.isArray(virtualJoin)
            ) {
                throw new Error(
                    `virtualJoin của "${objectName}.${columnName}" phải là một object.`
                );
            }

            const join = virtualJoin as Record<string, unknown>;
            for (const property of ['table', 'database', 'column', 'displayColumn', 'targetConnection'] as const) {
                if (
                    join[property] !== undefined &&
                    (typeof join[property] !== 'string' || !join[property].trim())
                ) {
                    throw new Error(
                        `virtualJoin.${property} của "${objectName}.${columnName}" phải là string.`
                    );
                }
            }

            if (typeof join.table !== 'string' || !join.table.trim()) {
                throw new Error(
                    `virtualJoin.table của "${objectName}.${columnName}" là bắt buộc.`
                );
            }

            parsedVirtualJoin = {
                table: join.table.trim(),
                database: typeof join.database === 'string'
                    ? join.database.trim()
                    : undefined,
                column: typeof join.column === 'string'
                    ? join.column.trim()
                    : undefined,
                displayColumn: typeof join.displayColumn === 'string'
                    ? join.displayColumn.trim()
                    : undefined,
                targetConnection: typeof join.targetConnection === 'string'
                    ? join.targetConnection.trim()
                    : undefined
            };
        }

        result[columnName.toLowerCase()] = {
            label: label as string | undefined,
            values: parsedValues,
            options: options === undefined ? undefined : parsedOptions,
            allowNull: allowNull as boolean | undefined,
            virtualJoin: parsedVirtualJoin
        };
    }

    return result;
}

function parseDocument(text: string): DisplayLabelDocument {
    let data: unknown;
    const jsonText = text.replace(/^\uFEFF/, '');

    try {
        data = JSON.parse(jsonText);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`Không thể parse ${DISPLAY_LABELS_FILE}: ${message}`);
    }

    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('Nội dung file nhãn phải là một JSON object.');
    }

    const raw = data as Record<string, unknown>;
    if (raw.version !== 1 || !Array.isArray(raw.objects)) {
        throw new Error('File nhãn yêu cầu "version": 1 và "objects": [].');
    }

    const globalValues: Record<string, string> = {};
    if (raw.globalValues !== undefined) {
        if (!raw.globalValues || typeof raw.globalValues !== 'object' || Array.isArray(raw.globalValues)) {
            throw new Error('globalValues phải là một JSON object ánh xạ value sang label.');
        }
        for (const [value, label] of Object.entries(raw.globalValues)) {
            if (typeof label !== 'string') {
                throw new Error('Nhãn globalValues cho ' + value + ' phải là string.');
            }
            globalValues[value] = label;
        }
    }

    const objects = raw.objects.map((item, index) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
            throw new Error(`Phần tử objects[${index}] không hợp lệ.`);
        }

        const object = item as Record<string, unknown>;
        if (typeof object.name !== 'string' || !object.name.trim()) {
            throw new Error(`objects[${index}].name phải là tên Table/View.`);
        }

        if (object.connection !== undefined && typeof object.connection !== 'string') {
            throw new Error(`objects[${index}].connection phải là string.`);
        }

        if (
            typeof object.database !== 'string' ||
            !object.database.trim()
        ) {
            throw new Error(`objects[${index}].database phải là tên database.`);
        }

        if (
            object.objectType !== undefined &&
            object.objectType !== 'table' &&
            object.objectType !== 'view'
        ) {
            throw new Error(`objects[${index}].objectType chỉ nhận "table" hoặc "view".`);
        }

        return {
            name: object.name.trim(),
            database: object.database.trim(),
            connection: typeof object.connection === 'string'
                ? object.connection.trim()
                : undefined,
            objectType: object.objectType as 'table' | 'view' | undefined,
            columns: parseColumnLabels(object.columns, object.name)
        };
    });

    return { version: 1, objects, globalValues };
}

export async function loadDisplayLabels(
    config: NamedSqlConfig
): Promise<DisplayLabelDocument> {
    const uri = getDisplayLabelsUri();
    let text: string;

    try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        text = Buffer.from(bytes).toString('utf8');
    } catch (error) {
        if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') {
            return EMPTY_DOCUMENT;
        }

        vscode.window.showWarningMessage(
            `Không thể đọc ${DISPLAY_LABELS_FILE}: ${
                error instanceof Error ? error.message : String(error)
            }`
        );
        return EMPTY_DOCUMENT;
    }

    try {
        const document = parseDocument(text);
        const applicableObjects = document.objects.filter(object =>
            !object.connection || connectionMatches(object.connection, config)
        );

        return {
            version: 1,
            objects: applicableObjects.sort((a, b) =>
                Number(Boolean(a.connection)) - Number(Boolean(b.connection))
            ),
            globalValues: document.globalValues ?? {},
            activeDatabase: config.database
        };
    } catch (error) {
        vscode.window.showWarningMessage(
            error instanceof Error ? error.message : String(error)
        );
        return EMPTY_DOCUMENT;
    }
}

export function resolveDisplayLabels(
    document: DisplayLabelDocument | undefined,
    objectName: string
): ResolvedDisplayLabels {
    const columns: Record<string, ColumnDisplayLabel> = {};
    const normalizedName = normalizeIdentifier(objectName);

    for (const object of document?.objects ?? []) {
        if (
            normalizeIdentifier(object.name) !== normalizedName ||
            (object.database &&
                normalizeIdentifier(object.database) !==
                    normalizeIdentifier(document?.activeDatabase ?? ''))
        ) {
            continue;
        }

        for (const [columnName, column] of Object.entries(object.columns)) {
            const existing = columns[columnName] ?? {};
            columns[columnName] = {
                label: column.label ?? existing.label,
                values: {
                    ...(existing.values ?? {}),
                    ...(column.values ?? {})
                },
                options: column.options ?? existing.options,
                allowNull: column.allowNull ?? existing.allowNull,
                virtualJoin: column.virtualJoin ?? existing.virtualJoin,
                resolvedValues: {
                    ...(existing.resolvedValues ?? {}),
                    ...(column.resolvedValues ?? {})
                }
            };
        }
    }

    return { columns, globalValues: document?.globalValues ?? {} };
}

export async function setColumnDisplayLabel(
    config: NamedSqlConfig,
    objectName: string,
    columnName: string,
    label: string
): Promise<void> {
    const uri = getDisplayLabelsUri();
    let document: DisplayLabelDocument = {
        version: 1,
        objects: []
    };

    try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        document = parseDocument(Buffer.from(bytes).toString('utf8'));
    } catch (error) {
        if (!(error instanceof vscode.FileSystemError && error.code === 'FileNotFound')) {
            throw error;
        }
    }

    const normalizedObject = normalizeIdentifier(objectName);
    const databaseName = String(config.database ?? '');
    const normalizedDatabase = normalizeIdentifier(databaseName);
    const connectionName = config.name || databaseName;
    const matchingObjects = document.objects.filter(object =>
        normalizeIdentifier(object.name) === normalizedObject &&
        normalizeIdentifier(object.database) === normalizedDatabase &&
        (
            !object.connection ||
            object.connection === connectionName ||
            object.connection === getConnectionKey(config)
        )
    );
    let target = matchingObjects.find(
        object => object.connection === connectionName
    ) ?? matchingObjects[0];

    if (!target) {
        target = {
            name: objectName,
            database: databaseName,
            connection: connectionName,
            columns: {}
        };
        document.objects.push(target);
    }

    const normalizedColumn = columnName.toLowerCase();
    const existingKey = Object.keys(target.columns).find(
        key => key.toLowerCase() === normalizedColumn
    );
    const column = target.columns[existingKey ?? columnName] ?? {};

    const trimmedLabel = label.trim();
    if (trimmedLabel) {
        column.label = trimmedLabel;
    } else {
        delete column.label;
    }

    if (
        column.label === undefined &&
        column.values === undefined &&
        column.options === undefined &&
        column.allowNull === undefined &&
        column.virtualJoin === undefined
    ) {
        delete target.columns[existingKey ?? columnName];
    } else {
        target.columns[existingKey ?? columnName] = column;
    }

    if (!vscode.workspace.workspaceFolders?.length && globalStorageUri) {
        await vscode.workspace.fs.createDirectory(globalStorageUri);
    }

    await vscode.workspace.fs.writeFile(
        uri,
        Buffer.from(JSON.stringify(document, null, 2), 'utf8')
    );
}

export async function setColumnVirtualJoin(
    config: NamedSqlConfig,
    objectName: string,
    columnName: string,
    virtualJoin: VirtualJoinConfig
): Promise<void> {
    const uri = getDisplayLabelsUri();
    let document: DisplayLabelDocument = {
        version: 1,
        objects: []
    };

    try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        document = parseDocument(Buffer.from(bytes).toString('utf8'));
    } catch (error) {
        if (!(error instanceof vscode.FileSystemError && error.code === 'FileNotFound')) {
            throw error;
        }
    }

    const databaseName = String(config.database ?? '');
    const connectionName = config.name || databaseName;
    let target = document.objects.find(object =>
        normalizeIdentifier(object.name) === normalizeIdentifier(objectName) &&
        normalizeIdentifier(object.database) === normalizeIdentifier(databaseName) &&
        (
            !object.connection ||
            object.connection === connectionName ||
            object.connection === getConnectionKey(config)
        )
    );

    if (!target) {
        target = {
            name: objectName,
            database: databaseName,
            connection: connectionName,
            columns: {}
        };
        document.objects.push(target);
    }

    const columnKey = Object.keys(target.columns).find(
        key => key.toLowerCase() === columnName.toLowerCase()
    ) ?? columnName;
    const column = target.columns[columnKey] ?? {};
    column.virtualJoin = virtualJoin;
    delete column.resolvedValues;
    target.columns[columnKey] = column;

    if (!vscode.workspace.workspaceFolders?.length && globalStorageUri) {
        await vscode.workspace.fs.createDirectory(globalStorageUri);
    }

    await vscode.workspace.fs.writeFile(
        uri,
        Buffer.from(JSON.stringify(document, null, 2), 'utf8')
    );
}


/**
 * Cấu hình danh sách Key - Value cho một cột.
 * Giá trị option thay thế nhãn value cũ tương ứng để tránh hiển thị trùng.
 */
export async function promptColumnValueOptions(
    config: NamedSqlConfig,
    objectName: string,
    columnName: string
): Promise<{ options: ColumnValueOption[]; allowNull: boolean } | undefined> {
    const loaded = await loadDisplayLabels(config);
    const current = resolveDisplayLabels(loaded, objectName)
        .columns[columnName.toLowerCase()] ?? {};
    const currentOptions = current.options ?? [];
    const compactValue = currentOptions
        .map(option => `${String(option.value)}:${option.label}`)
        .join(', ');
    const raw = await vscode.window.showInputBox({
        title: `Cấu hình Key - Value: ${objectName}.${columnName}`,
        prompt: 'Nhập theo dạng KEY:LABEL, ví dụ A:Active, B:Inactive, D:Deleted. Để trống để xóa options.',
        value: compactValue,
        placeHolder: 'A:Active, B:Inactive, D:Deleted',
        ignoreFocusOut: true,
        validateInput: value => {
            if (!value.trim()) return undefined;
            const entries = value.split(',');
            const keys = new Set<string>();
            for (const entry of entries) {
                const separator = entry.indexOf(':');
                if (separator <= 0 || separator === entry.length - 1) {
                    return 'Mỗi cặp phải có dạng KEY:LABEL, ví dụ A:Active.';
                }
                const key = entry.slice(0, separator).trim();
                const label = entry.slice(separator + 1).trim();
                if (!key || !label) {
                    return 'KEY và LABEL không được để trống.';
                }
                if (keys.has(key)) {
                    return `Key "${key}" bị trùng.`;
                }
                keys.add(key);
            }
            return undefined;
        }
    });
    if (raw === undefined) return undefined;

    const options: ColumnValueOption[] = raw.trim()
        ? raw.split(',').map(entry => {
            const separator = entry.indexOf(':');
            const key = entry.slice(0, separator).trim();
            const label = entry.slice(separator + 1).trim();
            return { value: key, label };
        })
        : [];

    const nullChoice = await vscode.window.showQuickPick(
        [
            { label: 'Cho phép NULL', description: 'Hiển thị lựa chọn NULL khi sửa ô', value: true },
            { label: 'Không cho phép NULL', description: 'Ẩn lựa chọn NULL trong dropdown', value: false }
        ],
        {
            title: `Giá trị NULL cho ${objectName}.${columnName}`,
            placeHolder: 'Chọn có cho phép NULL hay không',
            ignoreFocusOut: true
        }
    );
    if (!nullChoice) return undefined;

    const uri = getDisplayLabelsUri();
    let document: DisplayLabelDocument = { version: 1, objects: [] };
    try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        document = parseDocument(Buffer.from(bytes).toString('utf8'));
    } catch (error) {
        if (!(error instanceof vscode.FileSystemError && error.code === 'FileNotFound')) {
            throw error;
        }
    }

    const databaseName = String(config.database ?? '');
    const connectionName = config.name || databaseName;
    const normalizedObject = normalizeIdentifier(objectName);
    let target = document.objects.find(object =>
        normalizeIdentifier(object.name) === normalizedObject &&
        normalizeIdentifier(object.database) === normalizeIdentifier(databaseName) &&
        (!object.connection ||
            object.connection === connectionName ||
            object.connection === getConnectionKey(config))
    );
    if (!target) {
        target = { name: objectName, database: databaseName, connection: connectionName, columns: {} };
        document.objects.push(target);
    }

    const columnKey = Object.keys(target.columns).find(
        key => key.toLowerCase() === columnName.toLowerCase()
    ) ?? columnName;
    const column = target.columns[columnKey] ?? {};
    const optionValues = new Set(options.map(option => String(option.value)));

    // Xóa nhãn value cũ nếu value đó đã được quản lý bởi options.
    if (column.values) {
        for (const value of optionValues) delete column.values[value];
        if (Object.keys(column.values).length === 0) delete column.values;
    }

    if (options.length > 0) column.options = options;
    else delete column.options;
    column.allowNull = nullChoice.value;
    delete column.resolvedValues;
    if (column.label === undefined && column.values === undefined &&
        column.options === undefined && column.allowNull === undefined &&
        column.virtualJoin === undefined) {
        delete target.columns[columnKey];
    } else {
        target.columns[columnKey] = column;
    }

    if (!vscode.workspace.workspaceFolders?.length && globalStorageUri) {
        await vscode.workspace.fs.createDirectory(globalStorageUri);
    }
    await vscode.workspace.fs.writeFile(
        uri,
        Buffer.from(JSON.stringify(document, null, 2), 'utf8')
    );

    return { options, allowNull: nullChoice.value };
}

export async function promptColumnDisplayLabel(
    config: NamedSqlConfig,
    objectName: string,
    columnName: string
): Promise<string | undefined> {
    const document = await loadDisplayLabels(config);
    const currentLabel =
        resolveDisplayLabels(document, objectName)
            .columns[columnName.toLowerCase()]
            ?.label ?? '';
    const label = await vscode.window.showInputBox({
        title: `Gắn nhãn cho ${objectName}.${columnName}`,
        prompt: 'Để trống để xóa nhãn hiện tại',
        value: currentLabel,
        placeHolder: columnName
    });

    if (label === undefined) {
        return undefined;
    }

    await setColumnDisplayLabel(
        config,
        objectName,
        columnName,
        label
    );
    return label.trim();
}

export async function promptValueDisplayLabel(
    config: NamedSqlConfig,
    objectName: string,
    columnName: string,
    value: string
): Promise<string | undefined> {
    const document = await loadDisplayLabels(config);
    const currentLabel =
        resolveDisplayLabels(document, objectName)
            .columns[columnName.toLowerCase()]
            ?.values?.[value] ?? '';
    const label = await vscode.window.showInputBox({
        title: `Gắn nhãn cho ${objectName}.${columnName} = ${value}`,
        prompt: 'Để trống để xóa nhãn hiện tại',
        value: currentLabel,
        placeHolder: `Nhãn cho ${value}`
    });

    if (label === undefined) {
        return undefined;
    }

    await setValueDisplayLabel(
        config,
        objectName,
        columnName,
        value,
        label
    );
    return label.trim();
}

export async function promptGlobalValueDisplayLabel(
    value: string
): Promise<string | undefined> {
    const uri = getDisplayLabelsUri();
    let document: DisplayLabelDocument = { version: 1, objects: [], globalValues: {} };
    try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        document = parseDocument(Buffer.from(bytes).toString('utf8'));
    } catch (error) {
        if (!(error instanceof vscode.FileSystemError && error.code === 'FileNotFound')) throw error;
    }
    const label = await vscode.window.showInputBox({
        title: 'Gắn nhãn chung cho giá trị: ' + value,
        prompt: 'Nhãn này áp dụng cho mọi bảng và kết nối. Để trống để xóa.',
        value: document.globalValues?.[value] ?? '',
        placeHolder: 'Nhãn hiển thị'
    });
    if (label === undefined) return undefined;
    const globalValues = { ...(document.globalValues ?? {}) };
    if (label.trim()) globalValues[value] = label.trim();
    else delete globalValues[value];
    document.globalValues = globalValues;
    if (!vscode.workspace.workspaceFolders?.length && globalStorageUri) {
        await vscode.workspace.fs.createDirectory(globalStorageUri);
    }
    await vscode.workspace.fs.writeFile(uri, Buffer.from(JSON.stringify(document, null, 2), 'utf8'));
    return label.trim();
}

async function setValueDisplayLabel(
    config: NamedSqlConfig,
    objectName: string,
    columnName: string,
    value: string,
    label: string
): Promise<void> {
    const uri = getDisplayLabelsUri();
    let document: DisplayLabelDocument = {
        version: 1,
        objects: []
    };

    try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        document = parseDocument(Buffer.from(bytes).toString('utf8'));
    } catch (error) {
        if (!(error instanceof vscode.FileSystemError && error.code === 'FileNotFound')) {
            throw error;
        }
    }

    const databaseName = String(config.database ?? '');
    const connectionName = config.name || databaseName;
    const normalizedObject = normalizeIdentifier(objectName);
    const normalizedDatabase = normalizeIdentifier(databaseName);
    const existingKey = document.objects.find(object =>
        normalizeIdentifier(object.name) === normalizedObject &&
        normalizeIdentifier(object.database) === normalizedDatabase &&
        (
            !object.connection ||
            object.connection === connectionName ||
            object.connection === getConnectionKey(config)
        )
    );
    let target = existingKey;

    if (!target) {
        target = {
            name: objectName,
            database: databaseName,
            connection: connectionName,
            columns: {}
        };
        document.objects.push(target);
    }

    const columnKey = Object.keys(target.columns).find(
        key => key.toLowerCase() === columnName.toLowerCase()
    ) ?? columnName;
    const column = target.columns[columnKey] ?? {};
    const values = { ...(column.values ?? {}) };
    const trimmedLabel = label.trim();

    if (trimmedLabel) {
        values[value] = trimmedLabel;
    } else {
        delete values[value];
    }

    column.values = values;
    if (
        column.label === undefined &&
        Object.keys(values).length === 0 &&
        column.options === undefined &&
        column.allowNull === undefined &&
        column.virtualJoin === undefined
    ) {
        delete target.columns[columnKey];
    } else {
        if (Object.keys(values).length === 0) {
            delete column.values;
        }
        target.columns[columnKey] = column;
    }

    if (!vscode.workspace.workspaceFolders?.length && globalStorageUri) {
        await vscode.workspace.fs.createDirectory(globalStorageUri);
    }

    await vscode.workspace.fs.writeFile(
        uri,
        Buffer.from(JSON.stringify(document, null, 2), 'utf8')
    );
}

export async function openDisplayLabelsFile(): Promise<void> {
    const uri = getDisplayLabelsUri();

    if (!vscode.workspace.workspaceFolders?.length && globalStorageUri) {
        await vscode.workspace.fs.createDirectory(globalStorageUri);
    }

    try {
        await vscode.workspace.fs.stat(uri);
    } catch (error) {
        if (!(error instanceof vscode.FileSystemError && error.code === 'FileNotFound')) {
            vscode.window.showErrorMessage(
                `Không thể kiểm tra ${DISPLAY_LABELS_FILE}: ${
                    error instanceof Error ? error.message : String(error)
                }`
            );
            return;
        }

        const sample: DisplayLabelDocument = {
            version: 1,
            globalValues: {
                A: 'Active',
                I: 'Inactive',
                D: 'Deleted'
            },
            objects: [
                {
                    name: 'dbo.YourTable',
                    database: 'MyDatabase',
                    columns: {
                        Status: {
                            label: 'Trạng thái',
                            values: {
                                A: 'Hoạt động',
                                I: 'Ngừng hoạt động'
                            },
                            options: [
                                { value: 'A', label: 'Hoạt động' },
                                { value: 'I', label: 'Ngừng hoạt động' },
                                { value: 'D', label: 'Đã xóa' }
                            ],
                            allowNull: true
                        },
                        CustomerId: {
                            label: 'Khách hàng',
                            virtualJoin: {
                                table: 'dbo.Customers',
                                column: 'Id',
                                displayColumn: 'Name'
                            }
                        }
                    }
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

export function registerDisplayLabelCommands(context: vscode.ExtensionContext): void {
    initDisplayLabels(context);

    context.subscriptions.push(
        vscode.commands.registerCommand(
            'sql-table-reader.openDisplayLabels',
            openDisplayLabelsFile
        )
    );
}
