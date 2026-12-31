import type { VisualEtlBlockManager } from './blockManager.js';
import type { VisualEtlDataColumn, VisualEtlDataBlock } from './blockTypes.js';

/**
 * Converts an incoming row stream into bounded blocks.
 * It never buffers more than batchSize rows before handing them to BlockManager.
 */
export class VisualEtlPartitionManager {
    private rows: unknown[][] = [];
    private partitionNumber = 0;
    private totalRows = 0;
    private readonly createdBlocks: VisualEtlDataBlock[] = [];

    constructor(
        private readonly blocks: VisualEtlBlockManager,
        private readonly workflowId: string,
        private readonly runId: string,
        private readonly producerNodeId: string,
        private readonly schema: VisualEtlDataColumn[],
        private readonly consumerNodeIds: string[],
        private readonly batchSize: number
    ) {
        if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 100000) {
            throw new Error('Batch size phải là số nguyên từ 1 đến 100.000.');
        }
    }

    async push(row: unknown[]): Promise<VisualEtlDataBlock | undefined> {
        this.rows.push(row);
        this.totalRows++;
        if (this.rows.length >= this.batchSize) return this.flush();
        return undefined;
    }

    async flush(forceEmpty = false): Promise<VisualEtlDataBlock | undefined> {
        if (!this.rows.length && !forceEmpty) return undefined;
        const rows = this.rows;
        this.rows = [];
        this.partitionNumber++;
        const block = await this.blocks.createBlock({
            workflowId: this.workflowId,
            runId: this.runId,
            producerNodeId: this.producerNodeId,
            partitionId: `part-${String(this.partitionNumber).padStart(6, '0')}`,
            schema: this.schema,
            rows,
            consumerNodeIds: this.consumerNodeIds
        });
        this.createdBlocks.push(block);
        return block;
    }

    getRowsRead(): number {
        return this.totalRows;
    }

    getBlockCount(): number {
        return this.partitionNumber;
    }

    getCreatedBlocks(): VisualEtlDataBlock[] {
        return this.createdBlocks.map(block => ({
            ...block,
            schema: block.schema.map(column => ({ ...column })),
            consumers: block.consumers.map(consumer => ({ ...consumer }))
        }));
    }
}
