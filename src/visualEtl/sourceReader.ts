import * as vscode from 'vscode';
import type { NamedSqlConfig } from '../database/types.js';
import { loadConfigsFromFile } from '../database/configService.js';
import { getConnectionKey } from '../database/connectionPool.js';
import { streamQueryRows } from '../database/query/streamEngine.js';
import { createProvider } from '../database/providers/ProviderFactory.js';
import { toProviderConfig, resolveProviderType } from '../database/providerAdapters.js';
import type { DatabaseQueryParameter, DatabaseProviderType } from '../database/providers/contracts/providerTypes.js';
import type { ProjectTableResource } from '../projects/projectService.js';
import { getActiveProject } from '../projects/projectService.js';
import type { VisualEtlWorkflow, VisualEtlSourceNode } from './types.js';
import { VisualEtlBlockManager } from './blockManager.js';
import type { VisualEtlDataBlock } from './blockTypes.js';
import { VisualEtlPartitionManager } from './partitionManager.js';
import { logVisualEtlNodeProgress } from './executionLogService.js';

interface SqlBuildResult {
    sql: string;
    parameters: DatabaseQueryParameter[];
    columns: string[];
}

function parseQualifiedName(input: string): string[] {
    const parts: string[] = [];
    let value = '';
    let quote: string | undefined;
    for (let i = 0; i < input.trim().length; i++) {
        const char = input.trim()[i];
        if (quote) {
            const close = quote === '[' ? ']' : quote;
            if (char === close) {
                if (input.trim()[i + 1] === close) { value += close; i++; }
                else quote = undefined;
            } else value += char;
        } else if (char === '[' || char === '"' || char === '`') {
            if (value.trim()) throw new Error('Tên bảng không hợp lệ.');
            quote = char;
        } else if (char === '.') {
            if (!value.trim()) throw new Error('Tên bảng không hợp lệ.');
            parts.push(value.trim()); value = '';
        } else value += char;
    }
    if (quote || !value.trim()) throw new Error('Tên bảng không hợp lệ hoặc chưa đóng quote.');
    parts.push(value.trim());
    if (parts.length > 3) throw new Error('Tên bảng không được vượt quá 3 phần.');
    return parts;
}

function quoteIdentifier(provider: DatabaseProviderType, value: string): string {
    if (!value.trim() || /[\u0000-\u001f]/.test(value)) throw new Error('Identifier không hợp lệ.');
    switch (provider) {
        case 'mssql': return `[${value.replace(/]/g, ']]')}]`;
        case 'mysql': return `\u0060${value.replace(/\u0060/g, '\u0060\u0060')}\u0060`;
        default: return `"${value.replace(/"/g, '""')}"`;
    }
}

function quoteTable(provider: DatabaseProviderType, tableName: string): string {
    return parseQualifiedName(tableName).map(part => quoteIdentifier(provider, part)).join('.');
}

function buildSourceSql(
    provider: DatabaseProviderType,
    table: ProjectTableResource,
    node: VisualEtlSourceNode,
    offset = 0,
    pageSize?: number
): SqlBuildResult {
    const params: DatabaseQueryParameter[] = [];
    const placeholder = (value: unknown): string => {
        const index = params.length;
        params.push({ name: `p${index}`, value });
        if (provider === 'mssql') return `@p${index}`;
        if (provider === 'postgres') return `$${index + 1}`;
        return '?';
    };
    const columns = node.config.selectedColumns?.length ? node.config.selectedColumns : [];
    const projection = columns.length
        ? columns.map(column => quoteIdentifier(provider, column)).join(', ')
        : '*';
    const where: string[] = [];
    for (const filter of node.config.filters ?? []) {
        const column = quoteIdentifier(provider, filter.column);
        const op = filter.operator;
        if (op === 'isNull' || op === 'isNotNull') {
            where.push(`${column} IS ${op === 'isNull' ? '' : 'NOT '}NULL`);
            continue;
        }
        if (op === 'in' || op === 'notIn') {
            const values = filter.values ?? [];
            if (!values.length) throw new Error(`Filter ${filter.column}: IN/NOT IN cần values.`);
            where.push(`${column} ${op === 'in' ? 'IN' : 'NOT IN'} (${values.map(placeholder).join(', ')})`);
            continue;
        }
        if (op === 'between') {
            if (filter.value === undefined || filter.secondValue === undefined) throw new Error(`Filter ${filter.column}: BETWEEN cần hai giá trị.`);
            where.push(`${column} BETWEEN ${placeholder(filter.value)} AND ${placeholder(filter.secondValue)}`);
            continue;
        }
        const value = filter.value;
        if (value === undefined) throw new Error(`Filter ${filter.column} thiếu giá trị.`);
        const operators: Record<string, string> = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=', contains: 'LIKE', startsWith: 'LIKE', endsWith: 'LIKE' };
        const sqlOperator = operators[op];
        if (!sqlOperator) throw new Error(`Filter operator không hỗ trợ: ${op}`);
        const parameterValue = op === 'contains' ? `%${String(value)}%`
            : op === 'startsWith' ? `${String(value)}%`
            : op === 'endsWith' ? `%${String(value)}` : value;
        where.push(`${column} ${sqlOperator} ${placeholder(parameterValue)}`);
    }

    const orderBy = node.config.orderBy?.length
        ? node.config.orderBy
        : (table.metadata?.primaryKeys ?? []).map(column => ({ column, direction: 'asc' as const }));
    const orderSql = orderBy.length
        ? ' ORDER BY ' + orderBy.map(item => `${quoteIdentifier(provider, item.column)} ${item.direction.toUpperCase() === 'DESC' ? 'DESC' : 'ASC'}`).join(', ')
        : '';
    const whereSql = where.length ? ` WHERE ${where.join((node.config.filterLogic ?? 'and') === 'or' ? ' OR ' : ' AND ')}` : '';
    const tableSql = quoteTable(provider, table.table);
    const limit = node.config.rowLimit;
    let sql: string;
    if (provider === 'mssql') {
        const top = limit ? ` TOP (${Math.floor(limit)})` : '';
        sql = `SELECT${top} ${projection} FROM ${tableSql}${whereSql}${orderSql}`;
    } else {
        if (!orderSql) throw new Error('Provider này cần Primary Key hoặc Order By để phân trang ổn định.');
        const effectiveSize = Math.min(pageSize ?? 10000, limit ?? Number.MAX_SAFE_INTEGER);
        sql = `SELECT ${projection} FROM ${tableSql}${whereSql}${orderSql} LIMIT ${placeholder(effectiveSize)} OFFSET ${placeholder(offset)}`;
    }
    return { sql, parameters: params, columns };
}

function getConnectionConfig(connectionKey: string): NamedSqlConfig {
    const config = loadConfigsFromFile().find(item => getConnectionKey(item) === connectionKey);
    if (!config) throw new Error(`Không tìm thấy Connection cấu hình trong VS Code Settings: ${connectionKey}`);
    return config;
}

function getOutputSchema(table: ProjectTableResource, columns: string[]): Array<{ name: string; dataType?: string; nullable?: boolean }> {
    const names = columns.length ? columns : (table.metadata?.columns ?? []).map(column => column.columnName);
    return names.map(name => {
        const meta = table.metadata?.columns?.find(column => column.columnName === name);
        return { name, dataType: meta?.dataType, nullable: meta?.isNullable };
    });
}

/**
 * Reads a physical table using bounded batches and emits run-scoped data blocks.
 * SQL Server uses the existing back-pressure streaming engine; other providers use
 * parameterized, ordered LIMIT/OFFSET pages until native streaming is available.
 */
export async function readPhysicalSourceToBlocks(
    workflow: VisualEtlWorkflow,
    node: VisualEtlSourceNode,
    runId: string,
    options: { cancellationToken?: vscode.CancellationToken; memoryThresholdBytes?: number; blockManager?: VisualEtlBlockManager } = {}
): Promise<{ rowsRead: number; blocksCreated: number; blocks: VisualEtlDataBlock[]; blockManager: VisualEtlBlockManager }> {
    if (node.type !== 'source') throw new Error('Node không phải Physical Source.');
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const table = active.manifest.tables.find(item => item.id === node.config.resourceId);
    if (!table || table.objectType !== 'table') throw new Error('Physical Source chỉ được đọc Table Resource trong Project.');
    const cfg = getConnectionConfig(table.connectionKey);
    const provider = resolveProviderType(cfg);
    const partitionStrategy = node.config.partition?.strategy ?? 'auto';
    if (!['auto', 'sequential'].includes(partitionStrategy)) {
        throw new Error(`Partition strategy "${partitionStrategy}" chưa được triển khai. Hiện tại Source Reader dùng streaming tuần tự; keyset/range/hash sẽ được bổ sung ở bước tiếp theo.`);
    }
    const consumers = workflow.edges.filter(edge => edge.sourceNodeId === node.id).map(edge => edge.targetNodeId);
    const batchSize = Math.min(100000, Math.max(1, node.config.batchSize ?? 10000));
    const blockManager = options.blockManager ?? new VisualEtlBlockManager(workflow.id, runId, { memoryThresholdBytes: options.memoryThresholdBytes });
    let partitionManager: VisualEtlPartitionManager | undefined;
    let columns: string[] = node.config.selectedColumns?.length
        ? node.config.selectedColumns
        : (table.metadata?.columns ?? []).map(column => column.columnName);

    const ensurePartitionManager = () => {
        if (!columns.length) throw new Error('Không xác định được schema cột của Source.');
        partitionManager ??= new VisualEtlPartitionManager(
            blockManager, workflow.id, runId, node.id,
            getOutputSchema(table, columns), consumers, batchSize
        );
        return partitionManager;
    };

    try {
        if (provider === 'mssql') {
            const built = buildSourceSql(provider, table, node, 0, batchSize);
            await streamQueryRows(cfg, built.sql, {
                cancellationToken: options.cancellationToken,
                parameters: built.parameters,
                onColumns: async actualColumns => {
                    columns = built.columns.length ? built.columns : actualColumns;
                    ensurePartitionManager();
                },
                onRow: async row => {
                    if (options.cancellationToken?.isCancellationRequested) throw new Error('Visual ETL Source đã bị hủy.');
                    const names = columns.length ? columns : Object.keys(row);
                    await ensurePartitionManager().push(names.map(name => row[name]));
                }
            });
        } else {
            const providerInstance = createProvider(toProviderConfig(cfg) as any);
            await providerInstance.connect();
            try {
                let offset = 0;
                let total = 0;
                while (true) {
                    if (options.cancellationToken?.isCancellationRequested) throw new Error('Visual ETL Source đã bị hủy.');
                    const remaining = node.config.rowLimit === undefined ? batchSize : Math.min(batchSize, node.config.rowLimit - total);
                    if (remaining <= 0) break;
                    const built = buildSourceSql(provider, table, node, offset, remaining);
                    const result = await providerInstance.execute(built.sql, built.parameters);
                    if (!columns.length) columns = result.columns;
                    ensurePartitionManager();
                    for (const row of result.rows) {
                        await ensurePartitionManager().push(columns.map(name => row[name]));
                    }
                    total += result.rows.length;
                    offset += result.rows.length;
                    if (result.rows.length < remaining) break;
                }
            } finally {
                await providerInstance.disconnect();
            }
        }
        const manager = ensurePartitionManager();
        await manager.flush(manager.getBlockCount() === 0);
        const rowsRead = manager.getRowsRead();
        await logVisualEtlNodeProgress(workflow.id, runId, node, 'Physical Source extraction completed.', {
            rowsRead, rowsWritten: rowsRead,
            details: { blocksCreated: manager.getBlockCount(), batchSize, provider }
        });
        return { rowsRead, blocksCreated: manager.getBlockCount(), blocks: manager.getCreatedBlocks(), blockManager };
    } catch (error) {
        if (!options.blockManager) await blockManager.cleanup();
        throw error;
    }
}
