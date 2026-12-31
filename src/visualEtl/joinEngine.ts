import * as fs from 'fs/promises';
import * as path from 'path';
import { createReadStream } from 'fs';
import { createInterface } from 'readline';
import { randomUUID } from 'crypto';
import { getActiveProject } from '../projects/projectService.js';
import type { VisualEtlBlockManager } from './blockManager.js';
import type { VisualEtlDataBlock, VisualEtlDataColumn } from './blockTypes.js';
import type { VisualEtlJoinNode, VisualEtlWorkflow } from './types.js';
import {
    startVisualEtlNode,
    finishVisualEtlNode,
    logVisualEtlNodeProgress
} from './executionLogService.js';

interface JoinKeyIndexes {
    left: number;
    right: number;
}

interface JoinCancellationToken { isCancellationRequested: boolean; }

function throwIfCancelled(token?: JoinCancellationToken): void {
    if (token?.isCancellationRequested) throw new Error('VISUAL_ETL_CANCELLED');
}

interface JoinPartition {
    leftPath: string;
    rightPath: string;
    depth: number;
}

function normalizeNumericKey(value: unknown): string {
    const text = String(value).trim();
    const match = text.match(/^([+-]?)(\\d+)(?:\\.(\\d*))?$/);
    if (!match) return text;
    const whole = match[2].replace(/^0+(?=\\d)/, '');
    const fraction = (match[3] ?? '').replace(/0+$/, '');
    const isZero = /^0+$/.test(whole) && !fraction;
    return (match[1] === '-' && !isZero ? '-' : '') + whole + (fraction ? '.' + fraction : '');
}

function encodeKey(row: unknown[], indexes: number[], schema: VisualEtlDataColumn[]): string | undefined {
    const values = indexes.map(index => {
        const value = row[index];
        if (value === null || value === undefined) return null;
        const type = (schema[index]?.dataType ?? '').toLowerCase();
        if (/int|decimal|numeric|money|float|real|number/.test(type)) {
            return { __type: 'numeric', value: normalizeNumericKey(value) };
        }
        if (typeof value === 'bigint') return { __type: 'bigint', value: value.toString() };
        if (value instanceof Date) return { __type: 'date', value: value.toISOString() };
        return value;
    });
    if (values.some(value => value === null)) return undefined;
    return JSON.stringify(values);
}

function hashKey(key: string, depth: number): number {
    let hash = 2166136261;
    const value = key + ':' + depth;
    for (let index = 0; index < value.length; index++) {
        hash ^= value.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

async function* readRows(filePath: string): AsyncGenerator<unknown[]> {
    try { await fs.access(filePath); } catch { return; }
    const reader = createInterface({ input: createReadStream(filePath), crlfDelay: Infinity });
    try {
        for await (const line of reader) {
            if (line.trim()) yield JSON.parse(line) as unknown[];
        }
    } finally {
        reader.close();
    }
}

async function appendPartitionRows(
    rows: unknown[][],
    folder: string,
    prefix: string,
    depth: number,
    keyForRow: (row: unknown[]) => string | undefined,
    token?: JoinCancellationToken
): Promise<void> {
    const buckets = 16;
    const buffers: string[][] = Array.from({ length: buckets }, () => []);
    for (const row of rows) {
        throwIfCancelled(token);
        const key = keyForRow(row);
        const bucket = key === undefined ? 0 : hashKey(key, depth) % buckets;
        buffers[bucket].push(JSON.stringify(row));
        if (buffers[bucket].length >= 512) {
            await fs.appendFile(path.join(folder, prefix + '-' + bucket + '.jsonl'), buffers[bucket].join('\n') + '\n', 'utf8');
            buffers[bucket] = [];
        }
    }
    for (let index = 0; index < buckets; index++) {
        if (buffers[index].length) {
            await fs.appendFile(path.join(folder, prefix + '-' + index + '.jsonl'), buffers[index].join('\n') + '\n', 'utf8');
        }
    }
}

async function partitionInputs(
    leftBlocks: VisualEtlDataBlock[],
    rightBlocks: VisualEtlDataBlock[],
    manager: VisualEtlBlockManager,
    nodeId: string,
    workflowId: string,
    runId: string,
    node: VisualEtlJoinNode,
    folder: string,
    depth: number,
    leftIndexes: number[],
    rightIndexes: number[],
    token?: JoinCancellationToken
): Promise<JoinPartition[]> {
    const prefix = 'd' + depth + '-' + randomUUID();
    for (const block of leftBlocks) {
        throwIfCancelled(token);
        const rows = await manager.readBlock(block.blockId, nodeId);
        await appendPartitionRows(rows, folder, prefix + '-l', depth, row => encodeKey(row, leftIndexes, leftBlocks[0].schema), token);
        await manager.acknowledge(block.blockId, nodeId);
        await logVisualEtlNodeProgress(workflowId, runId, node, 'Join Left input block partitioned.', {
            rowsRead: block.rowCount, details: { side: 'left', inputBlockId: block.blockId, partitionDepth: depth }
        });
    }
    for (const block of rightBlocks) {
        throwIfCancelled(token);
        const rows = await manager.readBlock(block.blockId, nodeId);
        await appendPartitionRows(rows, folder, prefix + '-r', depth, row => encodeKey(row, rightIndexes, rightBlocks[0].schema), token);
        await manager.acknowledge(block.blockId, nodeId);
        await logVisualEtlNodeProgress(workflowId, runId, node, 'Join Right input block partitioned.', {
            rowsRead: block.rowCount, details: { side: 'right', inputBlockId: block.blockId, partitionDepth: depth }
        });
    }

    const result: JoinPartition[] = [];
    for (let index = 0; index < 16; index++) {
        const leftPath = path.join(folder, prefix + '-l-' + index + '.jsonl');
        const rightPath = path.join(folder, prefix + '-r-' + index + '.jsonl');
        let leftExists = false;
        let rightExists = false;
        try { leftExists = (await fs.stat(leftPath)).size > 0; } catch { /* Empty bucket. */ }
        try { rightExists = (await fs.stat(rightPath)).size > 0; } catch { /* Empty bucket. */ }
        if (leftExists || rightExists) result.push({ leftPath, rightPath, depth });
    }
    return result;
}


async function repartition(
    partition: JoinPartition,
    folder: string,
    depth: number,
    leftIndexes: number[],
    rightIndexes: number[],
    leftSchema: VisualEtlDataColumn[],
    rightSchema: VisualEtlDataColumn[],
    token?: JoinCancellationToken
): Promise<JoinPartition[]> {
    const prefix = 'spill-' + depth + '-' + randomUUID();
    const leftBuffer: unknown[][] = [];
    const rightBuffer: unknown[][] = [];
    for await (const row of readRows(partition.leftPath)) {
        throwIfCancelled(token);
        leftBuffer.push(row);
        if (leftBuffer.length >= 512) {
            await appendPartitionRows(leftBuffer.splice(0), folder, prefix + '-l', depth, row => encodeKey(row, leftIndexes, leftSchema), token);
        }
    }
    if (leftBuffer.length) await appendPartitionRows(leftBuffer, folder, prefix + '-l', depth, row => encodeKey(row, leftIndexes, leftSchema), token);
    for await (const row of readRows(partition.rightPath)) {
        throwIfCancelled(token);
        rightBuffer.push(row);
        if (rightBuffer.length >= 512) {
            await appendPartitionRows(rightBuffer.splice(0), folder, prefix + '-r', depth, row => encodeKey(row, rightIndexes, rightSchema), token);
        }
    }
    if (rightBuffer.length) await appendPartitionRows(rightBuffer, folder, prefix + '-r', depth, row => encodeKey(row, rightIndexes, rightSchema), token);

    const children: JoinPartition[] = [];
    for (let index = 0; index < 16; index++) {
        const leftPath = path.join(folder, prefix + '-l-' + index + '.jsonl');
        const rightPath = path.join(folder, prefix + '-r-' + index + '.jsonl');
        let hasData = false;
        try { hasData = (await fs.stat(leftPath)).size > 0; } catch { /* Empty. */ }
        try { hasData ||= (await fs.stat(rightPath)).size > 0; } catch { /* Empty. */ }
        if (hasData) children.push({ leftPath, rightPath, depth });
    }
    await fs.rm(partition.leftPath, { force: true });
    await fs.rm(partition.rightPath, { force: true });
    return children;
}

export async function executeVisualEtlJoin(
    workflow: VisualEtlWorkflow,
    node: VisualEtlJoinNode,
    leftBlocks: VisualEtlDataBlock[],
    rightBlocks: VisualEtlDataBlock[],
    blockManager: VisualEtlBlockManager,
    runId: string,
    options: { outputBatchSize?: number; maxGroupsInMemory?: number; cancellationToken?: JoinCancellationToken } = {}
): Promise<{ rowsRead: number; rowsWritten: number; blocksCreated: number; blocks: VisualEtlDataBlock[] }> {
    if (!leftBlocks.length || !rightBlocks.length) throw new Error('Join cần dữ liệu ở cả hai nhánh đầu vào.');
    const keys = node.config.keys ?? [];
    if (!keys.length) throw new Error('Join cần khai báo ít nhất một cặp khóa leftColumn/rightColumn.');
    const leftSchema = leftBlocks[0].schema;
    const rightSchema = rightBlocks[0].schema;
    const leftIndexes = keys.map(key => leftSchema.findIndex(column => column.name === key.leftColumn));
    const rightIndexes = keys.map(key => rightSchema.findIndex(column => column.name === key.rightColumn));
    if (leftIndexes.some(index => index < 0) || rightIndexes.some(index => index < 0)) {
        throw new Error('Không tìm thấy một hoặc nhiều cột Join Key trong schema đầu vào.');
    }
    const signature = (schema: VisualEtlDataColumn[]) => schema.map(column => column.name).join('\u001f');
    if (leftBlocks.some(block => signature(block.schema) !== signature(leftSchema)) ||
        rightBlocks.some(block => signature(block.schema) !== signature(rightSchema))) {
        throw new Error('Các block trong cùng một nhánh Join phải có schema đồng nhất.');
    }
    if (leftBlocks.some(block => block.workflowId !== workflow.id || block.runId !== runId) ||
        rightBlocks.some(block => block.workflowId !== workflow.id || block.runId !== runId)) {
        throw new Error('Join chỉ nhận block thuộc Workflow Run hiện tại.');
    }

    const startedAt = Date.now();
    const batchSize = Math.max(1, Math.min(100000, options.outputBatchSize ?? 10000));
    const maxRows = Math.max(100, options.maxGroupsInMemory ?? 20000);
    const downstream = workflow.edges.filter(edge => edge.sourceNodeId === node.id).map(edge => edge.targetNodeId);
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const folder = path.join(path.dirname(active.manifestPath), 'etl', 'temp', workflow.id, runId,
        'join-' + node.id.replace(/[^a-zA-Z0-9_-]/g, '_') + '-' + randomUUID());
    await fs.mkdir(folder, { recursive: true });

    const outputSchema: VisualEtlDataColumn[] = [
        ...leftSchema.map(column => ({ ...column, name: 'left.' + column.name })),
        ...rightSchema.map(column => ({ ...column, name: 'right.' + column.name }))
    ];
    const outputBlocks: VisualEtlDataBlock[] = [];
    let outputRows: unknown[][] = [];
    let rowsRead = 0;
    let rowsWritten = 0;
    let blocksCreated = 0;
    const emit = async (force = false): Promise<void> => {
        while (outputRows.length >= batchSize || (force && outputRows.length)) {
            const rows = outputRows.splice(0, batchSize);
            const block = await blockManager.createBlock({
                workflowId: workflow.id, runId, producerNodeId: node.id,
                partitionId: 'join-' + String(++blocksCreated).padStart(6, '0'),
                schema: outputSchema, rows, consumerNodeIds: downstream
            });
            outputBlocks.push(block);
            rowsWritten += rows.length;
            await logVisualEtlNodeProgress(workflow.id, runId, node, 'Join output block persisted.', {
                rowsWritten: rows.length,
                details: { outputBlockId: block.blockId, blockRows: rows.length, storageType: block.storageType }
            });
        }
    };

    await startVisualEtlNode(workflow.id, runId, node);
    try {
        rowsRead = leftBlocks.reduce((sum, block) => sum + block.rowCount, 0)
            + rightBlocks.reduce((sum, block) => sum + block.rowCount, 0);
        const root = await partitionInputs(leftBlocks, rightBlocks, blockManager, node.id, workflow.id, runId, node, folder, 0, leftIndexes, rightIndexes, options.cancellationToken);
        const processPartition = async (partition: JoinPartition): Promise<void> => {
            const rightRows: unknown[][] = [];
            let overflow = false;
            for await (const row of readRows(partition.rightPath)) {
                throwIfCancelled(options.cancellationToken);
                if (rightRows.length >= maxRows) {
                    overflow = true;
                    break;
                }
                rightRows.push(row);
            }
            if (overflow) {
                if (partition.depth >= 8) {
                    throw new Error('Join bị skew: một key/partition quá lớn sau 8 lần chia. Cần xử lý skew key hoặc tăng giới hạn RAM có kiểm soát.');
                }
                const children = await repartition(partition, folder, partition.depth + 1, leftIndexes, rightIndexes, leftSchema, rightSchema, options.cancellationToken);
                for (const child of children) await processPartition(child);
                return;
            }

            const hash = new Map<string, Array<{ row: unknown[]; matched: boolean }>>();
            const nullKeyRightRows: unknown[][] = [];
            for (const row of rightRows) {
                const key = encodeKey(row, rightIndexes, rightSchema);
                if (key === undefined) {
                    nullKeyRightRows.push(row);
                    continue;
                }
                const list = hash.get(key) ?? [];
                list.push({ row, matched: false });
                hash.set(key, list);
            }
            for await (const leftRow of readRows(partition.leftPath)) {
                throwIfCancelled(options.cancellationToken);
                const key = encodeKey(leftRow, leftIndexes, leftSchema);
                const matches = key === undefined ? undefined : hash.get(key);
                if (matches?.length) {
                    for (const match of matches) {
                        match.matched = true;
                        outputRows.push([...leftRow, ...match.row]);
                        await emit();
                    }
                } else if (node.config.joinType === 'left' || node.config.joinType === 'full') {
                    outputRows.push([...leftRow, ...rightSchema.map(() => null)]);
                    await emit();
                }
            }
            if (node.config.joinType === 'right' || node.config.joinType === 'full') {
                for (const row of nullKeyRightRows) {
                    outputRows.push([...leftSchema.map(() => null), ...row]);
                    await emit();
                }
                for (const entries of hash.values()) {
                    for (const entry of entries) {
                        if (!entry.matched) {
                            outputRows.push([...leftSchema.map(() => null), ...entry.row]);
                            await emit();
                        }
                    }
                }
            }
            await fs.rm(partition.leftPath, { force: true });
            await fs.rm(partition.rightPath, { force: true });
        };

        let processedPartitions = 0;
        for (const partition of root) {
            throwIfCancelled(options.cancellationToken);
            await processPartition(partition);
            processedPartitions++;
            await logVisualEtlNodeProgress(workflow.id, runId, node, 'Join hash partition processed.', {
                details: { processedPartitions, totalPartitions: root.length, partitionDepth: partition.depth }
            });
        }
        await emit(true);
        if (outputBlocks.length === 0) {
            const emptyBlock = await blockManager.createBlock({
                workflowId: workflow.id,
                runId,
                producerNodeId: node.id,
                partitionId: 'empty-output',
                schema: outputSchema,
                rows: [],
                consumerNodeIds: downstream
            });
            outputBlocks.push(emptyBlock);
            blocksCreated++;
        }
        await finishVisualEtlNode(workflow.id, runId, node, 'succeeded', {
            rowsRead, rowsWritten, durationMs: Date.now() - startedAt
        });
        return { rowsRead, rowsWritten, blocksCreated, blocks: outputBlocks };
    } catch (error) {
        await finishVisualEtlNode(workflow.id, runId, node, 'failed', {
            rowsRead, rowsWritten, durationMs: Date.now() - startedAt,
            errorMessage: error instanceof Error ? error.message : String(error)
        });
        throw error;
    } finally {
        await fs.rm(folder, { recursive: true, force: true });
    }
}
