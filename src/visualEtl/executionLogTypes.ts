export type VisualEtlRunStatus = 'running' | 'succeeded' | 'failed' | 'cancelled';
export type VisualEtlNodeRunStatus = 'running' | 'succeeded' | 'failed' | 'skipped';
export type VisualEtlLogLevel = 'debug' | 'info' | 'warning' | 'error';

export interface VisualEtlNodeRunSummary {
    nodeId: string;
    nodeName: string;
    nodeType: string;
    status: VisualEtlNodeRunStatus;
    startedAt: string;
    finishedAt?: string;
    durationMs?: number;
    rowsRead?: number;
    rowsWritten?: number;
    errorMessage?: string;
}

export interface VisualEtlRunRecord {
    formatVersion: 1;
    runId: string;
    workflowId: string;
    workflowName: string;
    projectId: string;
    status: VisualEtlRunStatus;
    startedAt: string;
    finishedAt?: string;
    durationMs?: number;
    triggeredBy: 'manual' | 'schedule' | 'system';
    nodeCount: number;
    succeededNodeCount?: number;
    failedNodeCount?: number;
    workflowSnapshot: string;
}

export interface VisualEtlExecutionEvent {
    eventId: string;
    runId: string;
    timestamp: string;
    eventType:
        | 'run.started' | 'run.completed' | 'run.failed' | 'run.cancelled'
        | 'node.started' | 'node.completed' | 'node.failed' | 'node.skipped'
        | 'node.progress' | 'node.log'
        | 'block.created' | 'block.read' | 'block.spilled'
        | 'block.consumer.registered' | 'block.consumer.acknowledged' | 'block.released' | 'block.run.cleanup';
    level: VisualEtlLogLevel;
    message: string;
    nodeId?: string;
    nodeName?: string;
    nodeType?: string;
    durationMs?: number;
    rowsRead?: number;
    rowsWritten?: number;
    details?: Record<string, string | number | boolean | null>;
}

export interface VisualEtlRunDetails {
    run: VisualEtlRunRecord;
    nodes: VisualEtlNodeRunSummary[];
    events: VisualEtlExecutionEvent[];
}
