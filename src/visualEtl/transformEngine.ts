import * as fs from 'fs/promises';
import * as path from 'path';
import { createReadStream } from 'fs';
import { createInterface } from 'readline';
import { randomUUID } from 'crypto';
import { getActiveProject } from '../projects/projectService.js';
import type { VisualEtlBlockManager } from './blockManager.js';
import type { VisualEtlDataBlock, VisualEtlDataColumn } from './blockTypes.js';
import type { VisualEtlTransformNode, VisualEtlWorkflow, VisualEtlSourceFilter } from './types.js';
import { executeVisualEtlExternalSort } from './externalSortEngine.js';
import {
    startVisualEtlNode,
    finishVisualEtlNode,
    logVisualEtlNodeProgress
} from './executionLogService.js';

interface AggregateState {
    count: number;
    sum: bigint;
    scale: number;
    value?: unknown;
    hasValue: boolean;
}

interface GroupState {
    values: unknown[];
    aggregates: AggregateState[];
}

function decimalParts(value: unknown): { integer: bigint; scale: number } | undefined {
    if (value === null || value === undefined || value === '') return undefined;
    let text = typeof value === 'number' ? String(value) : String(value).trim();
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return undefined;
    const number = Number(text);
    if (!Number.isFinite(number)) return undefined;
    if (/e/i.test(text)) {
        const [mantissa, exponentText] = text.toLowerCase().split('e');
        const exponent = Number(exponentText);
        const sign = mantissa.startsWith('-') ? '-' : mantissa.startsWith('+') ? '+' : '';
        const unsigned = mantissa.replace(/^[+-]/, '');
        const [whole, fraction = ''] = unsigned.split('.');
        const digits = whole + fraction;
        const decimalPosition = whole.length + exponent;
        if (decimalPosition <= 0) text = sign + '0.' + '0'.repeat(-decimalPosition) + digits;
        else if (decimalPosition >= digits.length) text = sign + digits + '0'.repeat(decimalPosition - digits.length);
        else text = sign + digits.slice(0, decimalPosition) + '.' + digits.slice(decimalPosition);
    }
    const match = text.match(/^([+-]?)(\d*)(?:\.(\d*))?$/);
    if (!match) return undefined;
    const fraction = match[3] ?? '';
    const digits = (match[2] || '0') + fraction;
    return { integer: BigInt((match[1] === '-' ? '-' : '') + digits), scale: fraction.length };
}

function addDecimal(state: AggregateState, value: unknown): void {
    const parsed = decimalParts(value);
    if (!parsed) return;
    if (parsed.scale > state.scale) {
        state.sum *= 10n ** BigInt(parsed.scale - state.scale);
        state.scale = parsed.scale;
    }
    const aligned = parsed.scale < state.scale
        ? parsed.integer * (10n ** BigInt(state.scale - parsed.scale))
        : parsed.integer;
    state.sum += aligned;
    state.count++;
}

function decimalString(integer: bigint, scale: number): string {
    const negative = integer < 0n;
    let digits = (negative ? -integer : integer).toString().padStart(scale + 1, '0');
    if (scale > 0) {
        digits = digits.slice(0, -scale) + '.' + digits.slice(-scale);
        digits = digits.replace(/0+$/, '').replace(/\.$/, '');
    }
    return (negative ? '-' : '') + (digits || '0');
}

function averageString(state: AggregateState): string | null {
    if (!state.count) return null;
    const precision = 10;
    const numerator = state.sum * (10n ** BigInt(precision));
    const denominator = BigInt(state.count);
    const quotient = numerator / denominator;
    const remainder = numerator % denominator;
    const rounded = (remainder < 0n ? -remainder : remainder) * 2n >= denominator
        ? quotient + (numerator < 0n ? -1n : 1n)
        : quotient;
    return decimalString(rounded, precision + state.scale);
}

function compareValues(left: unknown, right: unknown): number {
    if (left === right) return 0;
    if (left === null || left === undefined) return -1;
    if (right === null || right === undefined) return 1;
    const a = decimalParts(left);
    const b = decimalParts(right);
    if (a && b) {
        const scale = Math.max(a.scale, b.scale);
        const av = a.integer * 10n ** BigInt(scale - a.scale);
        const bv = b.integer * 10n ** BigInt(scale - b.scale);
        return av < bv ? -1 : av > bv ? 1 : 0;
    }
    const ad = left instanceof Date ? left.getTime() : Date.parse(String(left));
    const bd = right instanceof Date ? right.getTime() : Date.parse(String(right));
    if (Number.isFinite(ad) && Number.isFinite(bd)) return ad < bd ? -1 : ad > bd ? 1 : 0;
    return String(left).localeCompare(String(right));
}

function matchesFilter(row: unknown[], columns: string[], filter: VisualEtlSourceFilter): boolean {
    const index = columns.indexOf(filter.column);
    if (index < 0) throw new Error(`Không tìm thấy cột filter "${filter.column}".`);
    const value = row[index];
    const target = filter.value;
    switch (filter.operator) {
        case 'isNull': return value === null || value === undefined;
        case 'isNotNull': return value !== null && value !== undefined;
        case 'eq': return compareValues(value, target) === 0;
        case 'neq': return compareValues(value, target) !== 0;
        case 'gt': return compareValues(value, target) > 0;
        case 'gte': return compareValues(value, target) >= 0;
        case 'lt': return compareValues(value, target) < 0;
        case 'lte': return compareValues(value, target) <= 0;
        case 'contains': return String(value ?? '').includes(String(target ?? ''));
        case 'startsWith': return String(value ?? '').startsWith(String(target ?? ''));
        case 'endsWith': return String(value ?? '').endsWith(String(target ?? ''));
        case 'in': return (filter.values ?? []).some(item => compareValues(value, item) === 0);
        case 'notIn': return !(filter.values ?? []).some(item => compareValues(value, item) === 0);
        case 'between': return compareValues(value, target) >= 0 && compareValues(value, filter.secondValue) <= 0;
        default: return false;
    }
}


function evaluateArithmeticExpression(expression: string, row: unknown[], schema: VisualEtlDataColumn[]): string | null {
    const tokens: string[] = [];
    const pattern = /\s*(\[[^\]]+\]|(?:\d+(?:\.\d*)?|\.\d+)|[A-Za-z_][A-Za-z0-9_]*|[()+*/-])/gy;
    let position = 0;
    while (position < expression.length) {
        pattern.lastIndex = position;
        const match = pattern.exec(expression);
        if (!match) {
            if (!expression.slice(position).trim()) break;
            throw new Error(`Biểu thức tính toán chứa ký tự không hỗ trợ tại vị trí ${position + 1}.`);
        }
        tokens.push(match[1]);
        position = pattern.lastIndex;
    }
    type DecimalValue = { integer: bigint; scale: number };
    const align = (left: DecimalValue, right: DecimalValue): [bigint, bigint, number] => {
        const scale = Math.max(left.scale, right.scale);
        return [
            left.integer * 10n ** BigInt(scale - left.scale),
            right.integer * 10n ** BigInt(scale - right.scale),
            scale
        ];
    };
    const add = (left: DecimalValue, right: DecimalValue, subtract = false): DecimalValue => {
        const [a, b, scale] = align(left, right);
        return { integer: subtract ? a - b : a + b, scale };
    };
    const multiply = (left: DecimalValue, right: DecimalValue): DecimalValue => ({
        integer: left.integer * right.integer,
        scale: left.scale + right.scale
    });
    const divide = (left: DecimalValue, right: DecimalValue): DecimalValue => {
        if (right.integer === 0n) throw new Error('Không thể chia cho 0 trong biểu thức tính toán.');
        const precision = 10;
        const numerator = left.integer * 10n ** BigInt(right.scale + precision);
        const denominator = right.integer * 10n ** BigInt(left.scale);
        const quotient = numerator / denominator;
        const remainder = numerator % denominator;
        const rounded = (remainder < 0n ? -remainder : remainder) * 2n >= (denominator < 0n ? -denominator : denominator)
            ? quotient + ((numerator < 0n) !== (denominator < 0n) ? -1n : 1n)
            : quotient;
        return { integer: rounded, scale: precision };
    };
    let cursor = 0;
    const primary = (): DecimalValue | null => {
        const token = tokens[cursor++];
        if (token === undefined) throw new Error('Biểu thức tính toán chưa hoàn chỉnh.');
        if (token === '+') return primary();
        if (token === '-') {
            const value = primary();
            return value === null ? null : { integer: -value.integer, scale: value.scale };
        }
        if (token === '(') {
            const value = additive();
            if (tokens[cursor++] !== ')') throw new Error('Thiếu dấu đóng ngoặc trong biểu thức.');
            return value;
        }
        if (/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(token)) {
            const parsed = decimalParts(token);
            if (!parsed) throw new Error('Hằng số số học không hợp lệ.');
            return parsed;
        }
        const columnName = token.startsWith('[') ? token.slice(1, -1) : token;
        const index = schema.findIndex(column => column.name === columnName);
        if (index < 0) throw new Error(`Biểu thức tham chiếu cột không tồn tại: ${columnName}`);
        const raw = row[index];
        if (raw === null || raw === undefined) return null;
        const value = decimalParts(raw);
        if (!value) throw new Error(`Giá trị cột "${columnName}" không phải số.`);
        return value;
    };
    const multiplicative = (): DecimalValue | null => {
        let value = primary();
        while (tokens[cursor] === '*' || tokens[cursor] === '/') {
            const operator = tokens[cursor++];
            const right = primary();
            if (value === null || right === null) value = null;
            else value = operator === '*' ? multiply(value, right) : divide(value, right);
        }
        return value;
    };
    const additive = (): DecimalValue | null => {
        let value = multiplicative();
        while (tokens[cursor] === '+' || tokens[cursor] === '-') {
            const operator = tokens[cursor++];
            const right = multiplicative();
            if (value === null || right === null) value = null;
            else value = add(value, right, operator === '-');
        }
        return value;
    };
    if (!tokens.length) throw new Error('Biểu thức tính toán không được để trống.');
    const result = additive();
    if (cursor !== tokens.length) throw new Error('Biểu thức tính toán không hợp lệ.');
    return result ? decimalString(result.integer, result.scale) : null;
}

function getColumnIndexes(schema: VisualEtlDataColumn[], names: string[]): number[] {
    return names.map(name => {
        const index = schema.findIndex(column => column.name === name);
        if (index < 0) throw new Error(`Không tìm thấy cột "${name}" trong input block.`);
        return index;
    });
}


async function* readJsonlRows(filePath: string): AsyncGenerator<unknown[]> {
    const reader = createInterface({ input: createReadStream(filePath), crlfDelay: Infinity });
    try {
        for await (const line of reader) {
            if (line.trim()) yield JSON.parse(line) as unknown[];
        }
    } finally {
        reader.close();
    }
}

function hashGroupKey(key: string, depth: number): number {
    const value = key + ':' + depth;
    let hash = 2166136261;
    for (let index = 0; index < value.length; index++) {
        hash ^= value.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

async function writeRowsToBuckets(
    rows: unknown[][],
    folder: string,
    prefix: string,
    depth: number,
    keyForRow: (row: unknown[]) => string
): Promise<string[]> {
    const bucketCount = 16;
    const buffers: string[][] = Array.from({ length: bucketCount }, () => []);
    const paths = Array.from({ length: bucketCount }, (_, index) =>
        path.join(folder, prefix + '-d' + depth + '-b' + String(index).padStart(2, '0') + '.jsonl'));
    for (const row of rows) {
        const bucket = hashGroupKey(keyForRow(row), depth) % bucketCount;
        buffers[bucket].push(JSON.stringify(row));
        if (buffers[bucket].length >= 512) {
            await fs.appendFile(paths[bucket], buffers[bucket].join('\n') + '\n', 'utf8');
            buffers[bucket] = [];
        }
    }
    for (let index = 0; index < bucketCount; index++) {
        if (buffers[index].length) {
            await fs.appendFile(paths[index], buffers[index].join('\n') + '\n', 'utf8');
        }
    }
    const existing: string[] = [];
    for (const filePath of paths) {
        try {
            const stat = await fs.stat(filePath);
            if (stat.size > 0) existing.push(filePath);
        } catch { /* Empty partition was never written. */ }
    }
    return existing;
}

async function repartitionJsonlFile(
    filePath: string,
    folder: string,
    prefix: string,
    depth: number,
    keyForRow: (row: unknown[]) => string
): Promise<string[]> {
    const buffer: unknown[][] = [];
    const output: string[] = [];
    for await (const row of readJsonlRows(filePath)) {
        buffer.push(row);
        if (buffer.length >= 512) {
            output.push(...await writeRowsToBuckets(buffer.splice(0), folder, prefix, depth, keyForRow));
        }
    }
    if (buffer.length) output.push(...await writeRowsToBuckets(buffer, folder, prefix, depth, keyForRow));
    return [...new Set(output)];
}

function createAggregateState(): AggregateState {
    return { count: 0, sum: 0n, scale: 0, hasValue: false };
}

/**
 * Executes block-oriented Transform nodes. Inputs are acknowledged only after
 * their rows have been processed and all output blocks have been persisted.
 */
export async function executeVisualEtlTransform(
    workflow: VisualEtlWorkflow,
    node: VisualEtlTransformNode,
    inputBlocks: VisualEtlDataBlock[],
    blockManager: VisualEtlBlockManager,
    runId: string,
    options: { outputBatchSize?: number } = {}
): Promise<{ rowsRead: number; rowsWritten: number; blocksCreated: number; blocks: VisualEtlDataBlock[] }> {
    const startedAt = Date.now();
    const batchSize = Math.max(1, Math.min(100000, options.outputBatchSize ?? 10000));
    const downstream = workflow.edges
        .filter(edge => edge.sourceNodeId === node.id)
        .map(edge => edge.targetNodeId);
    let rowsRead = 0;
    let rowsWritten = 0;
    let blocksCreated = 0;
    let outputSchema: VisualEtlDataColumn[] = [];
    let outputRows: unknown[][] = [];
    const outputBlocks: VisualEtlDataBlock[] = [];
    let aggregateTempFolder: string | undefined;

    const emit = async (force = false): Promise<void> => {
        while (outputRows.length >= batchSize || (force && outputRows.length > 0)) {
            const rows = outputRows.splice(0, batchSize);
            const block = await blockManager.createBlock({
                workflowId: workflow.id,
                runId,
                producerNodeId: node.id,
                partitionId: `transform-${String(++blocksCreated).padStart(6, '0')}`,
                schema: outputSchema,
                rows,
                consumerNodeIds: downstream
            });
            outputBlocks.push(block);
            rowsWritten += rows.length;
            await logVisualEtlNodeProgress(workflow.id, runId, node, 'Transform output block persisted.', {
                rowsWritten: rows.length,
                details: { outputBlockId: block.blockId, blockRows: rows.length, storageType: block.storageType }
            });
        }
    };

    if (node.config.operation === 'sort') {
        return executeVisualEtlExternalSort(workflow, node, inputBlocks, blockManager, runId, options);
    }

    await startVisualEtlNode(workflow.id, runId, node);
    try {
        if (node.config.operation === 'aggregate') {
            const firstSchema = inputBlocks[0]?.schema ?? [];
            const groupBy = node.config.groupBy ?? [];
            const aggregates = node.config.aggregates ?? [];
            if (!aggregates.length) throw new Error('Aggregate cần ít nhất một phép tính.');
            const groupIndexes = getColumnIndexes(firstSchema, groupBy);
            const aggregateIndexes = aggregates.map(item => item.column === '*' ? -1 : getColumnIndexes(firstSchema, [item.column])[0]);
            const outputNames = [...groupBy, ...aggregates.map(item => item.outputColumn)];
            if (new Set(outputNames).size !== outputNames.length) throw new Error('Tên cột đầu ra Aggregate bị trùng.');
            for (const item of aggregates) {
                if (item.operation !== 'count' && item.column === '*') throw new Error(`${item.operation.toUpperCase()} không hỗ trợ cột *.`);
                if (!item.outputColumn.trim()) throw new Error('Tên cột output của Aggregate không được để trống.');
            }
            outputSchema = [
                ...groupBy.map(name => firstSchema.find(column => column.name === name) ?? { name }),
                ...aggregates.map(item => ({
                    name: item.outputColumn,
                    dataType: item.operation === 'count' ? 'integer' : 'decimal',
                    nullable: item.operation !== 'count'
                }))
            ];
            const active = await getActiveProject();
            if (!active) throw new Error('Hãy mở một Project trước.');
            const aggregateFolder = path.join(
                path.dirname(active.manifestPath), 'etl', 'temp', workflow.id, runId,
                'aggregate-' + node.id.replace(/[^a-zA-Z0-9_-]/g, '_') + '-' + randomUUID()
            );
            aggregateTempFolder = aggregateFolder;
            await fs.mkdir(aggregateFolder, { recursive: true });
            const keyForRow = (row: unknown[]): string => JSON.stringify(
                groupIndexes.map(index => row[index]),
                (_key, value: unknown) => typeof value === 'bigint' ? value.toString() : value
            );
            const rootPrefix = 'root';
            for (const block of inputBlocks) {
                if (block.workflowId !== workflow.id || block.runId !== runId) {
                    throw new Error('Input block không thuộc Workflow Run hiện tại.');
                }
                if (block.schema.map(column => column.name).join('\u001f') !== firstSchema.map(column => column.name).join('\u001f')) {
                    throw new Error('Schema của các input block không đồng nhất.');
                }
                const rows = await blockManager.readBlock(block.blockId, node.id);
                rowsRead += rows.length;
                await writeRowsToBuckets(rows, aggregateFolder, rootPrefix, 0, keyForRow);
                await logVisualEtlNodeProgress(workflow.id, runId, node, 'Aggregate input block partitioned to disk.', {
                    rowsRead: rows.length, details: { inputBlockId: block.blockId, partitionCount: 16 }
                });
            }

            const maxGroupsInMemory = 20000;
            const processPartition = async (filePath: string, depth: number): Promise<void> => {
                const groups = new Map<string, GroupState>();
                let overflow = false;
                for await (const row of readJsonlRows(filePath)) {
                    const keyValues = groupIndexes.map(index => row[index]);
                    const key = keyForRow(row);
                    let group = groups.get(key);
                    if (!group && groups.size >= maxGroupsInMemory) {
                        overflow = true;
                        break;
                    }
                    if (!group) {
                        group = { values: keyValues, aggregates: aggregates.map(() => createAggregateState()) };
                        groups.set(key, group);
                    }
                    aggregates.forEach((definition, index) => {
                        const state = group!.aggregates[index];
                        const value = aggregateIndexes[index] < 0 ? 1 : row[aggregateIndexes[index]];
                        if (definition.operation === 'count') {
                            if (aggregateIndexes[index] < 0 || (value !== null && value !== undefined)) state.count++;
                            return;
                        }
                        if (value === null || value === undefined) return;
                        if (definition.operation === 'sum' || definition.operation === 'avg') {
                            if (!decimalParts(value)) {
                                throw new Error('Giá trị "' + String(value) + '" trong cột "' + definition.column + '" không phải số hợp lệ.');
                            }
                            addDecimal(state, value);
                            return;
                        }
                        if (!state.hasValue || (definition.operation === 'min'
                            ? compareValues(value, state.value) < 0
                            : compareValues(value, state.value) > 0)) {
                            state.value = value;
                            state.hasValue = true;
                        }
                    });
                }

                if (overflow) {
                    if (depth >= 8) {
                        throw new Error('Aggregate có quá nhiều group tập trung vào một partition. Hãy tăng số partition hoặc giảm cardinality của GROUP BY.');
                    }
                    const childFiles = await repartitionJsonlFile(
                        filePath, aggregateFolder, 'spill-' + depth + '-' + randomUUID(), depth + 1, keyForRow
                    );
                    await fs.rm(filePath, { force: true });
                    for (const childFile of childFiles) await processPartition(childFile, depth + 1);
                    return;
                }

                for (const group of groups.values()) {
                    const values = group.aggregates.map((state, index) => {
                        const operation = aggregates[index].operation;
                        if (operation === 'count') return state.count;
                        if (operation === 'sum') return state.count ? decimalString(state.sum, state.scale) : null;
                        if (operation === 'avg') return averageString(state);
                        return state.hasValue ? state.value : null;
                    });
                    outputRows.push([...group.values, ...values]);
                    await emit();
                }
                await fs.rm(filePath, { force: true });
            };

            const rootFiles: string[] = [];
            for (let index = 0; index < 16; index++) {
                const filePath = path.join(aggregateFolder, rootPrefix + '-d0-b' + String(index).padStart(2, '0') + '.jsonl');
                try {
                    const stat = await fs.stat(filePath);
                    if (stat.size > 0) rootFiles.push(filePath);
                } catch { /* Empty bucket. */ }
            }
            for (const filePath of rootFiles) await processPartition(filePath, 0);
            if (rowsRead === 0 && groupBy.length === 0) {
                outputRows.push(aggregates.map(item => item.operation === 'count' ? 0 : null));
            }
            await fs.rm(aggregateFolder, { recursive: true, force: true });
        } else if (node.config.operation === 'select' || node.config.operation === 'filter' || node.config.operation === 'derive') {
            const firstSchema = inputBlocks[0]?.schema ?? [];
            const selected = node.config.operation === 'select' && node.config.columns?.length
                ? node.config.columns : firstSchema.map(column => column.name);
            const selectedIndexes = getColumnIndexes(firstSchema, selected);
            const derivedColumns = node.config.operation === 'derive' ? (node.config.derivedColumns ?? []) : [];
            if (node.config.operation === 'derive' && !derivedColumns.length) throw new Error('Derive cần ít nhất một cột tính toán.');
            const derivedNames = derivedColumns.map(item => item.outputColumn);
            if (derivedNames.some(name => !name.trim()) || new Set([...selected, ...derivedNames]).size !== selected.length + derivedNames.length) {
                throw new Error('Tên cột tính toán bị trống, trùng nhau hoặc trùng với cột nguồn.');
            }
            outputSchema = [
                ...selectedIndexes.map(index => firstSchema[index]),
                ...derivedColumns.map(item => ({ name: item.outputColumn, dataType: 'decimal', nullable: true }))
            ];
            for (const block of inputBlocks) {
                if (block.workflowId !== workflow.id || block.runId !== runId) throw new Error('Input block không thuộc Workflow Run hiện tại.');
                if (block.schema.map(c => c.name).join('\u001f') !== firstSchema.map(c => c.name).join('\u001f')) {
                    throw new Error('Schema của các input block không đồng nhất.');
                }
                const rows = await blockManager.readBlock(block.blockId, node.id);
                for (const row of rows) {
                    rowsRead++;
                    const filters = node.config.filters ?? [];
                    const matches = filters.length === 0 || (
                        (node.config.filterLogic ?? 'and') === 'or'
                            ? filters.some(filter => matchesFilter(row, firstSchema.map(c => c.name), filter))
                            : filters.every(filter => matchesFilter(row, firstSchema.map(c => c.name), filter))
                    );
                    if (node.config.operation === 'filter' && !matches) continue;
                    const selectedValues = selectedIndexes.map(index => row[index]);
                    const calculatedValues = derivedColumns.map(item => evaluateArithmeticExpression(item.expression, row, firstSchema));
                    outputRows.push([...selectedValues, ...calculatedValues]);
                    await emit();
                }
                await emit(true);
                await blockManager.acknowledge(block.blockId, node.id);
            }
        } else {
            throw new Error(`Transform operation "${node.config.operation}" chưa được hỗ trợ trong phiên bản này.`);
        }

        await emit(true);
        if (outputBlocks.length === 0 && outputSchema.length > 0) {
            const emptyBlock = await blockManager.createBlock({
                workflowId: workflow.id,
                runId,
                producerNodeId: node.id,
                partitionId: 'empty-output',
                schema: outputSchema,
                rows: [],
                consumerNodeIds: workflow.edges.filter(edge => edge.sourceNodeId === node.id).map(edge => edge.targetNodeId)
            });
            outputBlocks.push(emptyBlock);
            blocksCreated++;
        }
        // Aggregate inputs remain available until all output blocks have been persisted.
        if (node.config.operation === 'aggregate') {
            for (const block of inputBlocks) await blockManager.acknowledge(block.blockId, node.id);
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
        if (aggregateTempFolder) await fs.rm(aggregateTempFolder, { recursive: true, force: true });
    }
}
