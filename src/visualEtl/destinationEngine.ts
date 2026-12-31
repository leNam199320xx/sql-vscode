import type { CancellationToken } from 'vscode';
import type { NamedSqlConfig } from '../database/types.js';
import { loadConfigsFromFile } from '../database/configService.js';
import { withDatabase, getConnectionKey } from '../database/connectionPool.js';
import { createProvider } from '../database/providers/ProviderFactory.js';
import type { IDatabaseProvider } from '../database/providers/contracts/IDatabaseProvider.js';
import type { DatabaseColumnInfo, DatabaseProviderType, QualifiedObjectName } from '../database/providers/contracts/providerTypes.js';
import type { CrudStatementExecutor } from '../database/providers/contracts/ICrudProvider.js';
import { resolveProviderType, toProviderConfig } from '../database/providerAdapters.js';
import type { VisualEtlDataBlock } from './blockTypes.js';
import type { VisualEtlDestinationNode, VisualEtlWorkflow } from './types.js';
import type { VisualEtlBlockManager } from './blockManager.js';
import { startVisualEtlNode, finishVisualEtlNode, logVisualEtlNodeProgress } from './executionLogService.js';

interface DestinationCancellationToken { isCancellationRequested: boolean; }

function throwIfCancelled(token?: DestinationCancellationToken): void {
    if (token?.isCancellationRequested) throw new Error('VISUAL_ETL_CANCELLED');
}

function quoteIdentifier(provider: DatabaseProviderType, value: string): string {
    if (!value.trim() || /[\u0000-\u001f]/.test(value)) throw new Error('Tên schema/table/column không hợp lệ.');
    switch (provider) {
        case 'mssql': return '[' + value.replace(/]/g, ']]') + ']';
        case 'mysql': {
            const tick = String.fromCharCode(96);
            return tick + value.split(tick).join(tick + tick) + tick;
        }
        default: return '"' + value.replace(/"/g, '""') + '"';
    }
}

function getTableName(node: VisualEtlDestinationNode, provider: DatabaseProviderType): QualifiedObjectName {
    const name = node.config.table?.trim();
    if (!name) throw new Error('Destination chưa cấu hình tên bảng.');
    if (name.includes('.') || name.includes('/') || name.includes('\\')) {
        throw new Error('Destination cần khai báo tên bảng riêng và schema ở trường Schema.');
    }
    if (provider === 'sqlite') return { name };
    return { schema: node.config.schema?.trim() || (provider === 'mssql' ? 'dbo' : provider === 'postgres' ? 'public' : undefined), name };
}

function qualifiedTable(provider: DatabaseProviderType, table: QualifiedObjectName): string {
    return [table.schema, table.name].filter((part): part is string => Boolean(part)).map(part => quoteIdentifier(provider, part)).join('.');
}

function placeholder(provider: DatabaseProviderType, index: number): string {
    if (provider === 'mssql') return '@p' + index;
    if (provider === 'postgres') return '$' + (index + 1);
    return '?';
}

function getConnectionConfig(connectionKey: string): NamedSqlConfig {
    const config = loadConfigsFromFile().find(item => getConnectionKey(item) === connectionKey);
    if (!config) throw new Error('Không tìm thấy Connection đích trong VS Code Settings.');
    return config;
}

function resolveColumns(block: VisualEtlDataBlock, destinationColumns: DatabaseColumnInfo[], columnMappings: Array<{ sourceColumn: string; targetColumn: string }> = []) {
    const sourceColumnNames = new Set(block.schema.map(column => column.name.toLowerCase()));
    const explicitMappings = new Map(columnMappings.map(mapping => [mapping.sourceColumn.toLowerCase(), mapping.targetColumn.toLowerCase()]));
    if (columnMappings.some(mapping => !sourceColumnNames.has(mapping.sourceColumn.toLowerCase()))) throw new Error('Column mapping tham chiếu cột nguồn không tồn tại.');
    if (explicitMappings.size !== columnMappings.length) throw new Error('Destination columnMappings có sourceColumn trùng.');
    const mappedTargets = columnMappings.map(mapping => mapping.targetColumn.toLowerCase());
    if (new Set(mappedTargets).size !== mappedTargets.length) throw new Error('Destination columnMappings có targetColumn trùng.');
    const targetByName = new Map(destinationColumns.map(column => [column.name.toLowerCase(), column]));
    const seen = new Set<string>();
    const seenTargets = new Set<string>();
    return block.schema.map((column, sourceIndex) => {
        const key = column.name.toLowerCase();
        if (!key || seen.has(key)) throw new Error('Schema đầu vào có tên cột trống hoặc trùng.');
        seen.add(key);
        const targetName = explicitMappings.get(key) ?? key;
        const target = targetByName.get(targetName);
        if (!target) throw new Error('Không tìm thấy cột đích cho cột nguồn: ' + column.name);
        if (seenTargets.has(target.name.toLowerCase())) throw new Error('Nhiều cột nguồn cùng ánh xạ đến một cột đích: ' + target.name);
        seenTargets.add(target.name.toLowerCase());
        return { sourceIndex, target };
    });
}

function isGenerated(column: DatabaseColumnInfo): boolean {
    return column.isIdentity === true || column.isComputed === true || column.isRowVersion === true ||
        column.isGenerated === true || ['timestamp', 'rowversion'].includes(column.dataType.toLowerCase());
}

function buildInsertStatement(provider: DatabaseProviderType, tableSql: string, columns: DatabaseColumnInfo[], values: unknown[]) {
    const insertable = columns.map((column, index) => ({ column, value: values[index] }))
        .filter(item => !isGenerated(item.column) && item.value !== undefined);
    if (!insertable.length) {
        return { sql: provider === 'mysql' ? 'INSERT INTO ' + tableSql + ' () VALUES ()' : 'INSERT INTO ' + tableSql + ' DEFAULT VALUES', parameters: [] as unknown[] };
    }
    const names = insertable.map(item => quoteIdentifier(provider, item.column.name));
    const parameters = insertable.map(item => item.value);
    return { sql: 'INSERT INTO ' + tableSql + ' (' + names.join(', ') + ') VALUES (' +
        parameters.map((_value, index) => placeholder(provider, index)).join(', ') + ')', parameters };
}

function buildUpsertStatement(provider: DatabaseProviderType, tableSql: string, columns: DatabaseColumnInfo[], values: unknown[], keyColumns: string[]) {
    const insertable = columns.map((column, index) => ({ column, value: values[index] }))
        .filter(item => !isGenerated(item.column) && item.value !== undefined);
    const keySet = new Set(keyColumns.map(key => key.toLowerCase()));
    for (const key of keySet) {
        const item = insertable.find(entry => entry.column.name.toLowerCase() === key);
        if (!item || item.value === null) throw new Error('Upsert thiếu giá trị khóa hoặc khóa NULL: ' + key);
    }
    if (!insertable.length) throw new Error('Upsert không có cột dữ liệu để ghi.');
    const names = insertable.map(item => quoteIdentifier(provider, item.column.name));
    const parameters = insertable.map(item => item.value);
    const valuesSql = parameters.map((_value, index) => placeholder(provider, index));
    const keySql = keyColumns.map(key => quoteIdentifier(provider, key));
    if (provider === 'mssql') {
        const sourceColumns = insertable.map(item => quoteIdentifier(provider, item.column.name));
        const updates = insertable.filter(item => !keySet.has(item.column.name.toLowerCase()));
        const matched = updates.length ? ' WHEN MATCHED THEN UPDATE SET ' + updates.map(item =>
            'target.' + quoteIdentifier(provider, item.column.name) + ' = source.' + quoteIdentifier(provider, item.column.name)).join(', ') : '';
        return { sql: 'MERGE INTO ' + tableSql + ' WITH (HOLDLOCK) AS target USING (VALUES (' +
            valuesSql.join(', ') + ')) AS source (' + sourceColumns.join(', ') + ') ON ' +
            keyColumns.map(key => 'target.' + quoteIdentifier(provider, key) + ' = source.' + quoteIdentifier(provider, key)).join(' AND ') +
            matched + ' WHEN NOT MATCHED THEN INSERT (' + names.join(', ') + ') VALUES (' +
            sourceColumns.map(column => 'source.' + column).join(', ') + ');', parameters };
    }
    const updates = insertable.filter(item => !keySet.has(item.column.name.toLowerCase()));
    if (provider === 'mysql') {
        const updateItems = updates.length ? updates : [insertable.find(item => keySet.has(item.column.name.toLowerCase()))!];
        return { sql: 'INSERT INTO ' + tableSql + ' (' + names.join(', ') + ') VALUES (' + valuesSql.join(', ') +
            ') ON DUPLICATE KEY UPDATE ' + updateItems.map(item => quoteIdentifier(provider, item.column.name) +
                ' = VALUES(' + quoteIdentifier(provider, item.column.name) + ')').join(', '), parameters };
    }
    return { sql: 'INSERT INTO ' + tableSql + ' (' + names.join(', ') + ') VALUES (' + valuesSql.join(', ') +
        ') ON CONFLICT (' + keySql.join(', ') + ') ' + (updates.length
            ? 'DO UPDATE SET ' + updates.map(item => quoteIdentifier(provider, item.column.name) +
                ' = excluded.' + quoteIdentifier(provider, item.column.name)).join(', ')
            : 'DO NOTHING'), parameters };
}

function sameColumnSet(left: string[], right: string[]): boolean {
    const a = new Set(left.map(value => value.toLowerCase()));
    const b = new Set(right.map(value => value.toLowerCase()));
    return a.size === b.size && [...a].every(value => b.has(value));
}

function validateUpsertKeys(keyColumns: string[], primaryKeys: Array<{ columns: string[] }>,
    indexes: Array<{ columns: string[]; isUnique: boolean; isPartial?: boolean }>, columns: DatabaseColumnInfo[]): void {
    if (!keyColumns.length) throw new Error('Upsert cần khai báo Primary Key hoặc Unique Key.');
    if (new Set(keyColumns.map(key => key.toLowerCase())).size !== keyColumns.length) throw new Error('Upsert keyColumns có cột trùng lặp.');
    const valid = primaryKeys.some(key => sameColumnSet(keyColumns, key.columns)) ||
        indexes.some(index => index.isUnique && !index.isPartial && sameColumnSet(keyColumns, index.columns));
    if (!valid) throw new Error('Upsert keyColumns phải khớp toàn bộ Primary Key hoặc một Unique Index không phải partial index.');
    const columnMap = new Map(columns.map(column => [column.name.toLowerCase(), column]));
    for (const key of keyColumns) {
        const column = columnMap.get(key.toLowerCase());
        if (!column) throw new Error('Không tìm thấy Upsert key trong schema đích: ' + key);
        if (isGenerated(column)) throw new Error('Không hỗ trợ dùng cột tự sinh làm Upsert key: ' + key);
    }
}

export async function executeVisualEtlDestination(
    workflow: VisualEtlWorkflow, node: VisualEtlDestinationNode, inputBlocks: VisualEtlDataBlock[],
    blockManager: VisualEtlBlockManager, runId: string,
    options: { cancellationToken?: CancellationToken } = {}
): Promise<{ rowsRead: number; rowsWritten: number; blocksCreated: number }> {
    if (!inputBlocks.length) throw new Error('Destination không nhận được block đầu vào.');
    const startedAt = Date.now();
    const connectionKey = node.config.connectionKey;
    if (!connectionKey) throw new Error('Destination chưa chọn Connection.');
    const { getActiveProject } = await import('../projects/projectService.js');
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    if (!active.manifest.connections.some(connection => connection.connectionKey === connectionKey)) {
        throw new Error('Connection đích chưa được thêm vào Project Resource Catalog.');
    }
    const rawConfig = getConnectionConfig(connectionKey);
    const config = await withDatabase(rawConfig, rawConfig.database ?? '');
    const providerType = resolveProviderType(config);
    const table = getTableName(node, providerType);
    const tableSql = qualifiedTable(providerType, table);
    const batchSize = Math.max(1, Math.min(10000, Math.floor(node.config.batchSize ?? 500)));
    const provider: IDatabaseProvider = createProvider(toProviderConfig(config) as any);
    let transaction: Awaited<ReturnType<IDatabaseProvider['beginTransaction']>> | undefined;
    let rowsRead = 0, rowsWritten = 0, pendingWritten = 0, committedBlocks = 0;
    const replaceMode = node.config.writeMode === 'replace';

    await startVisualEtlNode(workflow.id, runId, node);
    try {
        await provider.connect();
        const [tables, columns, primaryKeys, indexes] = await Promise.all([
            provider.getTables(undefined, table.schema),
            provider.getColumns(table.name, table.schema),
            provider.getPrimaryKeys(table.name, table.schema),
            provider.getIndexes(table.name, table.schema)
        ]);
        if (!tables.some(item => item.type === 'table' && item.name.toLowerCase() === table.name.toLowerCase())) {
            throw new Error('Destination phải là một physical table tồn tại; không hỗ trợ View hoặc object khác.');
        }
        if (!columns.length) throw new Error('Không đọc được metadata cột của Destination table.');
        const firstSchema = inputBlocks[0].schema;
        if (!resolveColumns(inputBlocks[0], columns, node.config.columnMappings ?? []).length) throw new Error('Destination nhận schema rỗng.');
        const canonicalKeyColumns = (node.config.keyColumns ?? []).map(key =>
            columns.find(column => column.name.toLowerCase() === key.toLowerCase())?.name ?? key
        );
        if (node.config.writeMode === 'upsert') {
            validateUpsertKeys(canonicalKeyColumns, primaryKeys, indexes, columns);
            const firstMapping = resolveColumns(inputBlocks[0], columns, node.config.columnMappings ?? []);
            const mappedTargetNames = new Set(firstMapping.map(item => item.target.name.toLowerCase()));
            for (const key of node.config.keyColumns ?? []) if (!mappedTargetNames.has(key.toLowerCase())) {
                throw new Error('Upsert key không được ánh xạ từ dữ liệu đầu vào: ' + key);
            }
        }
        if (replaceMode) {
            transaction = await provider.beginTransaction();
            throwIfCancelled(options.cancellationToken);
            const deleteSql = 'DELETE FROM ' + tableSql;
            await (transaction as unknown as CrudStatementExecutor).execute(deleteSql, []);
            await logVisualEtlNodeProgress(workflow.id, runId, node, 'Destination Replace cleared the target table inside its transaction.', {
                details: { writeMode: 'replace', provider: providerType, table: table.name, sqlTemplate: deleteSql }
            });
        }
        for (const block of inputBlocks) {
            throwIfCancelled(options.cancellationToken);
            if (block.workflowId !== workflow.id || block.runId !== runId) throw new Error('Destination chỉ nhận block thuộc Workflow Run hiện tại.');
            const mapping = resolveColumns(block, columns, node.config.columnMappings ?? []);
            if (block.schema.map(column => column.name.toLowerCase()).join('\u001f') !== firstSchema.map(column => column.name.toLowerCase()).join('\u001f')) {
                throw new Error('Các block Destination phải có schema và thứ tự cột đồng nhất.');
            }
            const rows = await blockManager.readBlock(block.blockId, node.id);
            rowsRead += rows.length;
            if (!replaceMode) transaction = await provider.beginTransaction();
            const executor = transaction as unknown as CrudStatementExecutor;
            try {
                for (let offset = 0; offset < rows.length; offset += batchSize) {
                    throwIfCancelled(options.cancellationToken);
                    const batch = rows.slice(offset, offset + batchSize);
                    const sqlTemplates = new Set<string>();
                    for (const row of batch) {
                        if (row.length !== mapping.length) throw new Error('Dòng dữ liệu có số cột không khớp schema.');
                        const targetColumns = mapping.map(item => item.target);
                        const values = mapping.map(item => row[item.sourceIndex]);
                        const statement = node.config.writeMode === 'upsert'
                            ? buildUpsertStatement(providerType, tableSql, targetColumns, values, canonicalKeyColumns)
                            : buildInsertStatement(providerType, tableSql, targetColumns, values);
                        sqlTemplates.add(statement.sql.replace(/\s+/g, ' ').trim());
                        await executor.execute(statement.sql, statement.parameters);
                        pendingWritten++;
                    }
                    await logVisualEtlNodeProgress(workflow.id, runId, node, 'Destination batch executed.', {
                        rowsRead: batch.length,
                        details: { batchSize: batch.length, writeMode: node.config.writeMode, provider: providerType, table: table.name, sqlTemplates: [...sqlTemplates].join(' ; ') }
                    });
                }
                if (!replaceMode) {
                    throwIfCancelled(options.cancellationToken);
                    await transaction!.commit();
                    transaction = undefined;
                    rowsWritten += pendingWritten;
                    pendingWritten = 0;
                    await blockManager.acknowledge(block.blockId, node.id);
                    committedBlocks++;
                }
            } catch (error) {
                if (!replaceMode && transaction?.isActive) {
                    try { await transaction.rollback(); } catch { /* Keep original failure. */ }
                    transaction = undefined;
                }
                throw error;
            }
        }
        if (replaceMode) {
            throwIfCancelled(options.cancellationToken);
            await transaction!.commit();
            transaction = undefined;
            rowsWritten = pendingWritten;
            pendingWritten = 0;
            for (const block of inputBlocks) await blockManager.acknowledge(block.blockId, node.id);
            committedBlocks = inputBlocks.length;
        }
        await finishVisualEtlNode(workflow.id, runId, node, 'succeeded', {
            rowsRead, rowsWritten, durationMs: Date.now() - startedAt,
            details: { writeMode: node.config.writeMode, provider: providerType, table: node.config.table ?? '', committedBlocks }
        });
        return { rowsRead, rowsWritten, blocksCreated: 0 };
    } catch (error) {
        if (transaction?.isActive) {
            try { await transaction.rollback(); } catch { /* Keep original failure. */ }
        }
        await finishVisualEtlNode(workflow.id, runId, node, 'failed', {
            rowsRead, rowsWritten, durationMs: Date.now() - startedAt,
            errorMessage: error instanceof Error ? error.message : String(error),
            details: { writeMode: node.config.writeMode, committedBlocks }
        });
        throw error;
    } finally {
        // SQL Server provider uses the extension-wide shared pool; do not close it after this node.
        if (providerType !== 'mssql') await provider.disconnect().catch(() => undefined);
    }
}
