import * as fs from 'fs/promises';
import * as path from 'path';
import { createReadStream } from 'fs';
import { createInterface } from 'readline';
import { randomUUID } from 'crypto';
import { getActiveProject } from '../projects/projectService.js';
import type { VisualEtlBlockManager } from './blockManager.js';
import type { VisualEtlDataBlock, VisualEtlDataColumn } from './blockTypes.js';
import type { VisualEtlTransformNode, VisualEtlWorkflow } from './types.js';
import {
    startVisualEtlNode,
    finishVisualEtlNode,
    logVisualEtlNodeProgress
} from './executionLogService.js';

interface SortCursor {
    runIndex: number;
    iterator: AsyncIterator<string>;
    close: () => void;
    row?: unknown[];
}

interface SortKey {
    index: number;
    direction: 'asc' | 'desc';
}

function decimalValue(value: unknown): { integer: bigint; scale: number } | undefined {
    if (typeof value !== 'number' && typeof value !== 'string') return undefined;
    const text = String(value).trim();
    const match = text.match(/^([+-]?)(\d+)(?:\.(\d*))?$/);
    if (!match) return undefined;
    const fraction = match[3] ?? '';
    return {
        integer: BigInt((match[1] === '-' ? '-' : '') + match[2] + fraction),
        scale: fraction.length
    };
}

function compareValue(left: unknown, right: unknown): number {
    if (left === right) return 0;
    if (left === null || left === undefined) return -1;
    if (right === null || right === undefined) return 1;
    const a = decimalValue(left);
    const b = decimalValue(right);
    if (a && b) {
        const scale = Math.max(a.scale, b.scale);
        const av = a.integer * 10n ** BigInt(scale - a.scale);
        const bv = b.integer * 10n ** BigInt(scale - b.scale);
        return av < bv ? -1 : av > bv ? 1 : 0;
    }
    if (left instanceof Date || right instanceof Date) {
        const av = left instanceof Date ? left.getTime() : Date.parse(String(left));
        const bv = right instanceof Date ? right.getTime() : Date.parse(String(right));
        if (Number.isFinite(av) && Number.isFinite(bv)) return av < bv ? -1 : av > bv ? 1 : 0;
    }
    return String(left).localeCompare(String(right));
}

function compareRows(left: unknown[], right: unknown[], keys: SortKey[]): number {
    for (const key of keys) {
        const result = compareValue(left[key.index], right[key.index]);
        if (result !== 0) return key.direction === 'asc' ? result : -result;
    }
    return 0;
}

async function nextRow(cursor: SortCursor): Promise<boolean> {
    const next = await cursor.iterator.next();
    if (next.done) {
        cursor.row = undefined;
        return false;
    }
    cursor.row = JSON.parse(next.value) as unknown[];
    return true;
}


async function mergeSortedRunFiles(runPaths: string[], outputPath: string, keys: SortKey[]): Promise<void> {
    const cursors: SortCursor[] = [];
    const heap: SortCursor[] = [];
    const less = (a: SortCursor, b: SortCursor): boolean => {
        const result = compareRows(a.row ?? [], b.row ?? [], keys);
        return result < 0 || (result === 0 && a.runIndex < b.runIndex);
    };
    const push = (cursor: SortCursor): void => {
        heap.push(cursor);
        let index = heap.length - 1;
        while (index > 0) {
            const parent = Math.floor((index - 1) / 2);
            if (!less(heap[index], heap[parent])) break;
            [heap[index], heap[parent]] = [heap[parent], heap[index]];
            index = parent;
        }
    };
    const pop = (): SortCursor | undefined => {
        if (!heap.length) return undefined;
        const first = heap[0];
        const last = heap.pop()!;
        if (heap.length) {
            heap[0] = last;
            let index = 0;
            while (true) {
                const left = index * 2 + 1;
                const right = left + 1;
                let smallest = index;
                if (left < heap.length && less(heap[left], heap[smallest])) smallest = left;
                if (right < heap.length && less(heap[right], heap[smallest])) smallest = right;
                if (smallest === index) break;
                [heap[index], heap[smallest]] = [heap[smallest], heap[index]];
                index = smallest;
            }
        }
        return first;
    };

    try {
        for (let index = 0; index < runPaths.length; index++) {
            const reader = createInterface({ input: createReadStream(runPaths[index]), crlfDelay: Infinity });
            const cursor: SortCursor = {
                runIndex: index,
                iterator: reader[Symbol.asyncIterator](),
                close: () => reader.close()
            };
            if (await nextRow(cursor)) {
                cursors.push(cursor);
                push(cursor);
            } else cursor.close();
        }
        let buffer: string[] = [];
        await fs.writeFile(outputPath, '', 'utf8');
        while (heap.length) {
            const cursor = pop()!;
            buffer.push(JSON.stringify(cursor.row));
            if (buffer.length >= 1024) {
                await fs.appendFile(outputPath, buffer.join('\n') + '\n', 'utf8');
                buffer = [];
            }
            if (await nextRow(cursor)) push(cursor);
            else cursor.close();
        }
        if (buffer.length) await fs.appendFile(outputPath, buffer.join('\n') + '\n', 'utf8');
    } finally {
        for (const cursor of cursors) cursor.close();
    }
}

/**
 * External merge sort:
 * - sorts one input block at a time and persists each sorted run as JSONL;
 * - merges the runs using one current row per run;
 * - never loads the complete dataset or all sorted runs into RAM.
 */
export async function executeVisualEtlExternalSort(
    workflow: VisualEtlWorkflow,
    node: VisualEtlTransformNode,
    inputBlocks: VisualEtlDataBlock[],
    blockManager: VisualEtlBlockManager,
    runId: string,
    options: { outputBatchSize?: number } = {}
): Promise<{ rowsRead: number; rowsWritten: number; blocksCreated: number; blocks: VisualEtlDataBlock[] }> {
    if (node.config.operation !== 'sort') throw new Error('External Sort chỉ xử lý Transform operation sort.');
    const sortBy = node.config.sortBy ?? [];
    if (!sortBy.length) throw new Error('Sort cần ít nhất một cột sắp xếp.');
    const startedAt = Date.now();
    const batchSize = Math.max(1, Math.min(100000, options.outputBatchSize ?? 10000));
    const downstream = workflow.edges.filter(edge => edge.sourceNodeId === node.id).map(edge => edge.targetNodeId);
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const tempRoot = path.resolve(path.dirname(active.manifestPath), 'etl', 'temp', workflow.id, runId);
    const sortFolder = path.join(tempRoot, 'sort-' + node.id.replace(/[^a-zA-Z0-9_-]/g, '_') + '-' + randomUUID());
    await fs.mkdir(sortFolder, { recursive: true });

    let rowsRead = 0;
    let rowsWritten = 0;
    let blocksCreated = 0;
    let outputRows: unknown[][] = [];
    const outputBlocks: VisualEtlDataBlock[] = [];
    const cursors: SortCursor[] = [];

    const emit = async (force = false): Promise<void> => {
        while (outputRows.length >= batchSize || (force && outputRows.length > 0)) {
            const rows = outputRows.splice(0, batchSize);
            const block = await blockManager.createBlock({
                workflowId: workflow.id,
                runId,
                producerNodeId: node.id,
                partitionId: 'sort-' + String(++blocksCreated).padStart(6, '0'),
                schema: inputBlocks[0]?.schema ?? [],
                rows,
                consumerNodeIds: downstream
            });
            outputBlocks.push(block);
            rowsWritten += rows.length;
            await logVisualEtlNodeProgress(workflow.id, runId, node, 'External Sort output block persisted.', {
                rowsRead, rowsWritten,
                details: { outputBlockId: block.blockId, blockRows: rows.length, storageType: block.storageType }
            });
        }
    };

    await startVisualEtlNode(workflow.id, runId, node);
    try {
        const schema: VisualEtlDataColumn[] = inputBlocks[0]?.schema ?? [];
        const keys: SortKey[] = sortBy.map(item => {
            const index = schema.findIndex(column => column.name === item.column);
            if (index < 0) throw new Error('Không tìm thấy cột Sort: ' + item.column);
            return { index, direction: item.direction };
        });
        const schemaSignature = schema.map(column => column.name).join('\u001f');
        let runNumber = 0;

        for (const block of inputBlocks) {
            if (block.workflowId !== workflow.id || block.runId !== runId) {
                throw new Error('Input block không thuộc Workflow Run hiện tại.');
            }
            if (block.schema.map(column => column.name).join('\u001f') !== schemaSignature) {
                throw new Error('Schema của các input block không đồng nhất.');
            }
            const rows = await blockManager.readBlock(block.blockId, node.id);
            rows.sort((a, b) => compareRows(a, b, keys));
            const filePath = path.join(sortFolder, 'run-' + String(++runNumber).padStart(6, '0') + '.jsonl');
            const content = rows.map(row => JSON.stringify(row)).join('\n');
            await fs.writeFile(filePath, content ? content + '\n' : '', 'utf8');
            rowsRead += rows.length;
            await blockManager.acknowledge(block.blockId, node.id);
            await logVisualEtlNodeProgress(workflow.id, runId, node, 'Sorted input block persisted as an external run.', {
                rowsRead,
                details: { inputBlockId: block.blockId, runNumber, runRows: rows.length }
            });
        }

        let mergePaths = Array.from({ length: runNumber }, (_, index) =>
            path.join(sortFolder, 'run-' + String(index + 1).padStart(6, '0') + '.jsonl'));
        let mergePass = 0;
        const mergeFanIn = 32;
        while (mergePaths.length > mergeFanIn) {
            const nextPaths: string[] = [];
            for (let offset = 0; offset < mergePaths.length; offset += mergeFanIn) {
                const group = mergePaths.slice(offset, offset + mergeFanIn);
                const outputPath = path.join(sortFolder, 'merge-' + mergePass + '-' + nextPaths.length + '.jsonl');
                await mergeSortedRunFiles(group, outputPath, keys);
                nextPaths.push(outputPath);
                for (const oldPath of group) await fs.rm(oldPath, { force: true });
            }
            mergePaths = nextPaths;
            await logVisualEtlNodeProgress(workflow.id, runId, node, 'External Sort merge pass completed.', {
                rowsRead, rowsWritten,
                details: { mergePass, inputRunCount: mergePaths.length, mergeFanIn }
            });
            mergePass++;
        }
        for (let index = 0; index < mergePaths.length; index++) {
            const reader = createInterface({ input: createReadStream(mergePaths[index]), crlfDelay: Infinity });
            const cursor: SortCursor = {
                runIndex: index,
                iterator: reader[Symbol.asyncIterator](),
                close: () => reader.close()
            };
            if (await nextRow(cursor)) cursors.push(cursor);
            else cursor.close();
        }

        // Binary min-heap keeps the merge cost logarithmic in the number of runs.
        const heap: SortCursor[] = [];
        const less = (a: SortCursor, b: SortCursor): boolean => {
            const result = compareRows(a.row ?? [], b.row ?? [], keys);
            return result < 0 || (result === 0 && a.runIndex < b.runIndex);
        };
        const push = (cursor: SortCursor): void => {
            heap.push(cursor);
            let index = heap.length - 1;
            while (index > 0) {
                const parent = Math.floor((index - 1) / 2);
                if (!less(heap[index], heap[parent])) break;
                [heap[index], heap[parent]] = [heap[parent], heap[index]];
                index = parent;
            }
        };
        const pop = (): SortCursor | undefined => {
            if (!heap.length) return undefined;
            const first = heap[0];
            const last = heap.pop()!;
            if (heap.length) {
                heap[0] = last;
                let index = 0;
                while (true) {
                    const left = index * 2 + 1;
                    const right = left + 1;
                    let smallest = index;
                    if (left < heap.length && less(heap[left], heap[smallest])) smallest = left;
                    if (right < heap.length && less(heap[right], heap[smallest])) smallest = right;
                    if (smallest === index) break;
                    [heap[index], heap[smallest]] = [heap[smallest], heap[index]];
                    index = smallest;
                }
            }
            return first;
        };

        for (const cursor of cursors) push(cursor);
        while (heap.length) {
            const cursor = pop()!;
            outputRows.push(cursor.row!);
            if (outputRows.length >= batchSize) await emit();
            if (await nextRow(cursor)) push(cursor);
            else cursor.close();
        }
        await emit(true);
        await finishVisualEtlNode(workflow.id, runId, node, 'succeeded', {
            rowsRead, rowsWritten, durationMs: Date.now() - startedAt
        });
        return { rowsRead, rowsWritten, blocksCreated, blocks: outputBlocks };
    } catch (error) {
        for (const cursor of cursors) cursor.close();
        await finishVisualEtlNode(workflow.id, runId, node, 'failed', {
            rowsRead, rowsWritten, durationMs: Date.now() - startedAt,
            errorMessage: error instanceof Error ? error.message : String(error)
        });
        throw error;
    } finally {
        for (const cursor of cursors) cursor.close();
        await fs.rm(sortFolder, { recursive: true, force: true });
    }
}
