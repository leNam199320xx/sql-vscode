export type VisualEtlBlockStorage = 'memory' | 'disk';
export type VisualEtlBlockCompression = 'none' | 'gzip';
export type VisualEtlBlockStatus = 'available' | 'processing' | 'completed' | 'consumed' | 'released';

export interface VisualEtlDataColumn {
    name: string;
    dataType?: string;
    nullable?: boolean;
}

export interface VisualEtlBlockConsumer {
    nodeId: string;
    acknowledged: boolean;
    acknowledgedAt?: string;
}

export interface VisualEtlDataBlock {
    blockId: string;
    workflowId: string;
    runId: string;
    producerNodeId: string;
    partitionId: string;
    schema: VisualEtlDataColumn[];
    rowCount: number;
    sizeBytes: number;
    storedBytes: number;
    storageType: VisualEtlBlockStorage;
    compression: VisualEtlBlockCompression;
    status: VisualEtlBlockStatus;
    createdAt: string;
    consumers: VisualEtlBlockConsumer[];
}

export interface VisualEtlBlockManagerOptions {
    /** Maximum serialized block size retained in memory before spilling to disk. */
    memoryThresholdBytes?: number;
    /** Compress disk-spilled blocks. Enabled by default. */
    compressDiskSpill?: boolean;
}

export interface CreateVisualEtlBlockInput {
    workflowId: string;
    runId: string;
    producerNodeId: string;
    partitionId: string;
    schema: VisualEtlDataColumn[];
    rows: unknown[][];
    consumerNodeIds: string[];
    storagePreference?: 'auto' | 'memory' | 'disk';
}

export interface VisualEtlBlockEventDetails {
    blockId: string;
    partitionId: string;
    rowCount: number;
    sizeBytes: number;
    storedBytes?: number;
    storageType?: VisualEtlBlockStorage;
    compression?: VisualEtlBlockCompression;
    consumerNodeId?: string;
}
