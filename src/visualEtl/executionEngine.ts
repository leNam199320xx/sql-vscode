import * as vscode from 'vscode';
import type { VisualEtlDataBlock } from './blockTypes.js';
import { VisualEtlBlockManager } from './blockManager.js';
import {
    executeVisualEtlNodeWithLogging,
    finishVisualEtlNode,
    finishVisualEtlRun,
    startVisualEtlRun
} from './executionLogService.js';
import { readPhysicalSourceToBlocks } from './sourceReader.js';
import { executeVisualEtlTransform } from './transformEngine.js';
import { executeVisualEtlDerivedSource } from './derivedSourceEngine.js';
import { executeVisualEtlJoin } from './joinEngine.js';
import { executeVisualEtlDestination } from './destinationEngine.js';
import { validateVisualEtlWorkflow } from './visualEtlService.js';
import type { VisualEtlNode, VisualEtlWorkflow } from './types.js';

export interface VisualEtlExecutionOptions {
    triggeredBy?: 'manual' | 'schedule' | 'system';
    cancellationToken?: vscode.CancellationToken;
    memoryThresholdBytes?: number;
    outputBatchSize?: number;
    /** Supplied by a parent Subworkflow invocation; values are block streams keyed by input port ID. */
    inputPorts?: Record<string, VisualEtlDataBlock[]>;
    /** Shared by nested executions so blocks are not copied or prematurely cleaned up. */
    blockManager?: VisualEtlBlockManager;
    ownsBlockManager?: boolean;
    /** Parent workflow consumers that must retain each returned output port block. */
    outputConsumerNodeIds?: Record<string, string[]>;
}

export interface VisualEtlExecutionResult {
    runId: string;
    status: 'succeeded' | 'failed' | 'cancelled';
    nodeCount: number;
    succeededNodeCount: number;
    rowsRead: number;
    rowsWritten: number;
    blocksCreated: number;
    outputPorts: Record<string, VisualEtlDataBlock[]>;
}

function getTopologicalOrder(workflow: VisualEtlWorkflow): VisualEtlNode[] {
    const nodes = new Map(workflow.nodes.map(node => [node.id, node]));
    const incoming = new Map(workflow.nodes.map(node => [node.id, 0]));
    const outgoing = new Map<string, string[]>();
    for (const edge of workflow.edges) {
        if (!nodes.has(edge.sourceNodeId) || !nodes.has(edge.targetNodeId)) {
            throw new Error('Workflow có edge tham chiếu node không tồn tại.');
        }
        incoming.set(edge.targetNodeId, (incoming.get(edge.targetNodeId) ?? 0) + 1);
        const targets = outgoing.get(edge.sourceNodeId) ?? [];
        targets.push(edge.targetNodeId);
        outgoing.set(edge.sourceNodeId, targets);
    }

    const ready = workflow.nodes.filter(node => incoming.get(node.id) === 0);
    const ordered: VisualEtlNode[] = [];
    while (ready.length) {
        const node = ready.shift()!;
        ordered.push(node);
        for (const targetId of outgoing.get(node.id) ?? []) {
            const remaining = (incoming.get(targetId) ?? 0) - 1;
            incoming.set(targetId, remaining);
            if (remaining === 0) {
                const target = nodes.get(targetId);
                if (target) ready.push(target);
            }
        }
    }
    if (ordered.length !== workflow.nodes.length) {
        throw new Error('Workflow chứa vòng lặp hoặc dependency không thể sắp xếp.');
    }
    return ordered;
}

/**
 * Executes the currently supported Visual ETL DAG nodes in dependency order.
 * Every run has mandatory logs and one shared run-scoped block manager.
 * Destination commits bounded batches (or one atomic Replace transaction).
 */
export async function executeVisualEtlWorkflow(
    workflow: VisualEtlWorkflow,
    options: VisualEtlExecutionOptions = {}
): Promise<VisualEtlExecutionResult> {
    const issues = await validateVisualEtlWorkflow(workflow);
    if (issues.length) {
        throw new Error('Workflow chưa hợp lệ:\n' + issues.map(issue => '- ' + issue.message).join('\n'));
    }

    const order = getTopologicalOrder(workflow);
    const run = await startVisualEtlRun(workflow, options.triggeredBy ?? 'manual');
    const ownsBlockManager = !options.blockManager || options.ownsBlockManager === true;
    const blockManager = options.blockManager ?? new VisualEtlBlockManager(workflow.id, run.runId, {
        memoryThresholdBytes: options.memoryThresholdBytes
    });
    const outputPorts: Record<string, VisualEtlDataBlock[]> = {};
    const outputs = new Map<string, VisualEtlDataBlock[]>();
    let status: VisualEtlExecutionResult['status'] = 'succeeded';
    let rowsRead = 0;
    let rowsWritten = 0;
    let blocksCreated = 0;
    let succeededNodeCount = 0;
    let runFinished = false;

    try {
        for (let index = 0; index < order.length; index++) {
            const node = order[index];
            if (options.cancellationToken?.isCancellationRequested) {
                status = 'cancelled';
                for (const skipped of order.slice(index)) {
                    await finishVisualEtlNode(workflow.id, run.runId, skipped, 'skipped');
                }
                break;
            }

            const incomingEdges = workflow.edges.filter(edge => edge.targetNodeId === node.id);
            const inputBlocks = incomingEdges.flatMap(edge => outputs.get(edge.sourceNodeId) ?? []);
            let result: { rowsRead?: number; rowsWritten?: number; blocksCreated?: number; blocks?: VisualEtlDataBlock[] } = {};

            if (node.type === 'subworkflowInput') {
                result = await executeVisualEtlNodeWithLogging(workflow.id, run.runId, node, async () => {
                    const blocks = options.inputPorts?.[node.config.portId];
                    if (!blocks) throw new Error('Không có input block stream cho port: ' + node.config.portId);
                    const consumerIds = workflow.edges.filter(edge => edge.sourceNodeId === node.id).map(edge => edge.targetNodeId);
                    for (const block of blocks) await blockManager.registerConsumers(block.blockId, consumerIds);
                    return { blocks };
                });
            } else if (node.type === 'subworkflowOutput') {
                result = await executeVisualEtlNodeWithLogging(workflow.id, run.runId, node, async () => {
                    if (!inputBlocks.length) throw new Error('Output Node không nhận được block stream từ upstream.');
                    if (outputPorts[node.config.portId]) throw new Error('Output port bị khai báo nhiều lần: ' + node.config.portId);
                    const parentConsumers = options.outputConsumerNodeIds?.[node.config.portId] ?? [];
                    for (const block of inputBlocks) {
                        await blockManager.registerConsumers(block.blockId, parentConsumers);
                        await blockManager.acknowledge(block.blockId, node.id);
                    }
                    outputPorts[node.config.portId] = inputBlocks;
                    return { blocks: [] };
                });
            } else if (node.type === 'source') {
                result = await executeVisualEtlNodeWithLogging(workflow.id, run.runId, node, () =>
                    readPhysicalSourceToBlocks(workflow, node, run.runId, {
                        cancellationToken: options.cancellationToken,
                        memoryThresholdBytes: options.memoryThresholdBytes,
                        blockManager
                    })
                );
            } else if (node.type === 'transform') {
                result = await executeVisualEtlTransform(workflow, node, inputBlocks, blockManager, run.runId, {
                    outputBatchSize: options.outputBatchSize
                });
            } else if (node.type === 'derivedSource') {
                result = await executeVisualEtlDerivedSource(workflow, node, inputBlocks, blockManager, run.runId);
            } else if (node.type === 'join') {
                const incomingNodeIds = [...new Set(incomingEdges.map(edge => edge.sourceNodeId))];
                const leftNodeId = node.config.leftInputNodeId ?? incomingNodeIds[0];
                const rightNodeId = node.config.rightInputNodeId ?? incomingNodeIds.find(id => id !== leftNodeId);
                if (!leftNodeId || !rightNodeId || leftNodeId === rightNodeId) {
                    throw new Error('Join cần xác định hai upstream node khác nhau cho nhánh Left và Right.');
                }
                result = await executeVisualEtlJoin(
                    workflow,
                    node,
                    outputs.get(leftNodeId) ?? [],
                    outputs.get(rightNodeId) ?? [],
                    blockManager,
                    run.runId,
                    { outputBatchSize: options.outputBatchSize, cancellationToken: options.cancellationToken }
                );
            } else if (node.type === 'destination') {
                result = await executeVisualEtlDestination(
                    workflow,
                    node,
                    inputBlocks,
                    blockManager,
                    run.runId,
                    { cancellationToken: options.cancellationToken }
                );
            }

            outputs.set(node.id, result.blocks ?? []);
            rowsRead += result.rowsRead ?? 0;
            rowsWritten += result.rowsWritten ?? 0;
            blocksCreated += result.blocksCreated ?? 0;
            succeededNodeCount++;
        }

        if (options.cancellationToken?.isCancellationRequested && status === 'succeeded') status = 'cancelled';
        await finishVisualEtlRun(workflow.id, run.runId, status);
        runFinished = true;
        return {
            runId: run.runId,
            status,
            nodeCount: workflow.nodes.length,
            succeededNodeCount,
            rowsRead,
            rowsWritten,
            blocksCreated,
            outputPorts
        };
    } catch (error) {
        status = options.cancellationToken?.isCancellationRequested ? 'cancelled' : 'failed';
        if (!runFinished) {
            try {
                await finishVisualEtlRun(workflow.id, run.runId, status);
                runFinished = true;
            } catch { /* Preserve the original execution error. */ }
        }
        if (status === 'cancelled') {
            return { runId: run.runId, status, nodeCount: workflow.nodes.length, succeededNodeCount, rowsRead, rowsWritten, blocksCreated, outputPorts };
        }
        throw error;
    } finally {
        if (ownsBlockManager) await blockManager.cleanup();
    }
}
