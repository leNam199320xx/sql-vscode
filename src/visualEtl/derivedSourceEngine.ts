import type { VisualEtlBlockManager } from './blockManager.js';
import type { VisualEtlDataBlock } from './blockTypes.js';
import type { VisualEtlDerivedSourceNode, VisualEtlWorkflow } from './types.js';
import {
    startVisualEtlNode,
    finishVisualEtlNode,
    logVisualEtlNodeProgress
} from './executionLogService.js';

/**
 * Creates a named Derived Source boundary over upstream blocks.
 * Data is copied into new run-scoped blocks so downstream branches can consume
 * the derived stream independently from its upstream producer.
 */
export async function executeVisualEtlDerivedSource(
    workflow: VisualEtlWorkflow,
    node: VisualEtlDerivedSourceNode,
    inputBlocks: VisualEtlDataBlock[],
    blockManager: VisualEtlBlockManager,
    runId: string
): Promise<{ rowsRead: number; rowsWritten: number; blocksCreated: number; blocks: VisualEtlDataBlock[] }> {
    const startedAt = Date.now();
    const downstream = workflow.edges
        .filter(edge => edge.sourceNodeId === node.id)
        .map(edge => edge.targetNodeId);
    const blocks: VisualEtlDataBlock[] = [];
    let rowsRead = 0;
    let rowsWritten = 0;

    await startVisualEtlNode(workflow.id, runId, node);
    try {
        for (const input of inputBlocks) {
            if (input.workflowId !== workflow.id || input.runId !== runId) {
                throw new Error('Input block không thuộc Workflow Run hiện tại.');
            }
            const rows = await blockManager.readBlock(input.blockId, node.id);
            const output = await blockManager.createBlock({
                workflowId: workflow.id,
                runId,
                producerNodeId: node.id,
                partitionId: input.partitionId,
                schema: input.schema,
                rows,
                consumerNodeIds: downstream,
                storagePreference: node.config.materialization === 'disk' ? 'disk' : 'auto'
            });
            blocks.push(output);
            rowsRead += rows.length;
            rowsWritten += rows.length;
            // The upstream block is acknowledged only after its derived copy is durable.
            await blockManager.acknowledge(input.blockId, node.id);
            await logVisualEtlNodeProgress(workflow.id, runId, node, 'Derived Source block materialized.', {
                rowsRead, rowsWritten,
                details: { inputBlockId: input.blockId, outputBlockId: output.blockId, storageType: output.storageType }
            });
        }
        await finishVisualEtlNode(workflow.id, runId, node, 'succeeded', {
            rowsRead, rowsWritten, durationMs: Date.now() - startedAt
        });
        return { rowsRead, rowsWritten, blocksCreated: blocks.length, blocks };
    } catch (error) {
        await finishVisualEtlNode(workflow.id, runId, node, 'failed', {
            rowsRead, rowsWritten, durationMs: Date.now() - startedAt,
            errorMessage: error instanceof Error ? error.message : String(error)
        });
        throw error;
    }
}
