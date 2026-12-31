import * as fs from 'fs/promises';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { gzip, gunzip } from 'zlib';
import { promisify } from 'util';
import { getActiveProject } from '../projects/projectService.js';
import { logVisualEtlBlockEvent } from './executionLogService.js';
import type { VisualEtlExecutionEvent } from './executionLogTypes.js';
import type {
    CreateVisualEtlBlockInput,
    VisualEtlBlockManagerOptions,
    VisualEtlDataBlock
} from './blockTypes.js';

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

interface StoredBlock {
    metadata: VisualEtlDataBlock;
    rows?: unknown[][];
    filePath?: string;
}

/**
 * Run-scoped block storage for streaming ETL nodes.
 * Blocks stay in memory until the configured threshold is reached, then spill to disk.
 * Disk spill uses gzip by default. A block is released only after every consumer ACKs it.
 */
export class VisualEtlBlockManager {
    private readonly blocks = new Map<string, StoredBlock>();
    private readonly memoryThresholdBytes: number;
    private readonly compressDiskSpill: boolean;
    private memoryBytes = 0;
    private runFolder?: string;

    constructor(
        private readonly workflowId: string,
        private readonly runId: string,
        options: VisualEtlBlockManagerOptions = {}
    ) {
        this.memoryThresholdBytes = Math.max(1024 * 1024, options.memoryThresholdBytes ?? 64 * 1024 * 1024);
        this.compressDiskSpill = options.compressDiskSpill !== false;
    }

    private async getRunFolder(): Promise<string> {
        if (this.runFolder) return this.runFolder;
        if (!/^[a-f0-9-]{36}$/i.test(this.workflowId) || !/^[a-f0-9-]{36}$/i.test(this.runId)) {
            throw new Error('Workflow ID hoặc Run ID không hợp lệ.');
        }
        const active = await getActiveProject();
        if (!active) throw new Error('Hãy mở một Project trước.');
        const root = path.resolve(path.dirname(active.manifestPath), 'etl', 'temp', this.workflowId, this.runId);
        await fs.mkdir(root, { recursive: true });
        this.runFolder = root;
        return root;
    }

    async createBlock(input: CreateVisualEtlBlockInput): Promise<VisualEtlDataBlock> {
        if (input.workflowId !== this.workflowId || input.runId !== this.runId) {
            throw new Error('Block phải thuộc đúng Workflow Run đang quản lý.');
        }
        const blockId = randomUUID();
        const serialized = JSON.stringify(input.rows, (_key, value: unknown) => typeof value === 'bigint' ? value.toString() : value);
        const payload = Buffer.from(serialized, 'utf8');
        const now = new Date().toISOString();
        const consumers = [...new Set(input.consumerNodeIds)].map(nodeId => ({ nodeId, acknowledged: false }));
        const metadata: VisualEtlDataBlock = {
            blockId,
            workflowId: this.workflowId,
            runId: this.runId,
            producerNodeId: input.producerNodeId,
            partitionId: input.partitionId,
            schema: input.schema,
            rowCount: input.rows.length,
            sizeBytes: payload.byteLength,
            storedBytes: payload.byteLength,
            storageType: 'memory',
            compression: 'none',
            status: consumers.length ? 'available' : 'completed',
            createdAt: now,
            consumers
        };
        const entry: StoredBlock = { metadata, rows: input.rows };
        if (input.storagePreference === 'disk' || this.memoryBytes + payload.byteLength > this.memoryThresholdBytes) {
            await this.spill(entry, payload);
        } else {
            this.memoryBytes += payload.byteLength;
        }
        this.blocks.set(blockId, entry);
        await this.log('block.created', 'Data block created.', metadata);
        if (consumers.length === 0) await this.release(blockId);
        return this.snapshot(metadata);
    }

    private async spill(entry: StoredBlock, payload: Buffer): Promise<void> {
        const folder = await this.getRunFolder();
        const compressed = this.compressDiskSpill;
        const stored = compressed ? await gzipAsync(payload) : payload;
        const filePath = path.join(folder, entry.metadata.blockId + (compressed ? '.json.gz' : '.json'));
        await fs.writeFile(filePath, stored, { flag: 'wx' });
        entry.filePath = filePath;
        entry.rows = undefined;
        entry.metadata.storageType = 'disk';
        entry.metadata.compression = compressed ? 'gzip' : 'none';
        entry.metadata.storedBytes = stored.byteLength;
        await this.log('block.spilled', 'Data block spilled to disk.', entry.metadata);
    }

    /** Adds nested-workflow consumers before any existing consumer can release a shared block. */
    async registerConsumers(blockId: string, consumerNodeIds: string[]): Promise<void> {
        const entry = this.requireBlock(blockId);
        if (entry.metadata.status === 'released') throw new Error('Không thể đăng ký consumer cho block đã giải phóng.');
        const added: string[] = [];
        for (const nodeId of [...new Set(consumerNodeIds)]) {
            if (!nodeId.trim()) continue;
            if (!entry.metadata.consumers.some(item => item.nodeId === nodeId)) {
                entry.metadata.consumers.push({ nodeId, acknowledged: false });
                added.push(nodeId);
            }
        }
        for (const nodeId of added) {
            await this.log('block.consumer.registered', 'Nested workflow consumer registered.', entry.metadata, nodeId);
        }
    }

    async readBlock(blockId: string, consumerNodeId: string): Promise<unknown[][]> {
        const entry = this.requireBlock(blockId);
        const consumer = entry.metadata.consumers.find(item => item.nodeId === consumerNodeId);
        if (!consumer) throw new Error('Node không phải consumer của block này.');
        if (consumer.acknowledged) throw new Error('Consumer đã ACK block và không được đọc lại.');
        if (entry.metadata.status === 'released') throw new Error('Block đã được giải phóng.');
        entry.metadata.status = 'processing';
        let rows: unknown[][];
        if (entry.rows) {
            rows = entry.rows;
        } else if (entry.filePath) {
            const stored = await fs.readFile(entry.filePath);
            const raw = entry.metadata.compression === 'gzip' ? await gunzipAsync(stored) : stored;
            rows = JSON.parse(raw.toString('utf8')) as unknown[][];
        } else {
            throw new Error('Không tìm thấy dữ liệu của block.');
        }
        await this.log('block.read', 'Data block read by consumer.', entry.metadata, consumerNodeId);
        return rows;
    }

    async acknowledge(blockId: string, consumerNodeId: string): Promise<boolean> {
        const entry = this.requireBlock(blockId);
        const consumer = entry.metadata.consumers.find(item => item.nodeId === consumerNodeId);
        if (!consumer) throw new Error('Node không phải consumer của block này.');
        if (!consumer.acknowledged) {
            consumer.acknowledged = true;
            consumer.acknowledgedAt = new Date().toISOString();
            await this.log('block.consumer.acknowledged', 'Consumer acknowledged data block.', entry.metadata, consumerNodeId);
        }
        const allAcknowledged = entry.metadata.consumers.every(item => item.acknowledged);
        if (allAcknowledged) await this.release(blockId);
        return allAcknowledged;
    }

    async release(blockId: string): Promise<void> {
        const entry = this.requireBlock(blockId);
        if (!entry.metadata.consumers.every(item => item.acknowledged)) {
            throw new Error('Không thể giải phóng block khi vẫn còn consumer chưa ACK.');
        }
        if (entry.metadata.status === 'released') return;
        if (entry.rows) {
            this.memoryBytes = Math.max(0, this.memoryBytes - entry.metadata.sizeBytes);
            entry.rows = undefined;
        }
        if (entry.filePath) {
            await fs.rm(entry.filePath, { force: true });
            entry.filePath = undefined;
        }
        entry.metadata.status = 'released';
        await this.log('block.released', 'Data block released.', entry.metadata);
    }

    getBlock(blockId: string): VisualEtlDataBlock {
        return this.snapshot(this.requireBlock(blockId).metadata);
    }

    getMemoryUsageBytes(): number {
        return this.memoryBytes;
    }

    async cleanup(): Promise<void> {
        for (const [blockId, entry] of this.blocks) {
            if (entry.rows) {
                this.memoryBytes = Math.max(0, this.memoryBytes - entry.metadata.sizeBytes);
                entry.rows = undefined;
            }
            if (entry.filePath) {
                await fs.rm(entry.filePath, { force: true });
                entry.filePath = undefined;
            }
            entry.metadata.status = 'released';
            await this.log('block.run.cleanup', 'Block storage cleaned up at end of run.', entry.metadata);
            this.blocks.delete(blockId);
        }
        if (this.runFolder) await fs.rm(this.runFolder, { recursive: true, force: true });
    }

    private requireBlock(blockId: string): StoredBlock {
        const entry = this.blocks.get(blockId);
        if (!entry) throw new Error('Không tìm thấy block trong Run hiện tại.');
        return entry;
    }

    private snapshot(metadata: VisualEtlDataBlock): VisualEtlDataBlock {
        return {
            ...metadata,
            schema: metadata.schema.map(column => ({ ...column })),
            consumers: metadata.consumers.map(consumer => ({ ...consumer }))
        };
    }

    private async log(
        eventType: Extract<VisualEtlExecutionEvent['eventType'], `block.${string}`>,
        message: string,
        block: VisualEtlDataBlock,
        consumerNodeId?: string
    ): Promise<void> {
        await logVisualEtlBlockEvent(this.workflowId, this.runId, eventType, message, {
            blockId: block.blockId,
            partitionId: block.partitionId,
            rowCount: block.rowCount,
            sizeBytes: block.sizeBytes,
            storedBytes: block.storedBytes,
            storageType: block.storageType,
            compression: block.compression,
            consumerNodeId
        });
    }
}
