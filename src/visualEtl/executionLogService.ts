import * as fs from 'fs/promises';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { getActiveProject } from '../projects/projectService.js';
import type { VisualEtlWorkflow, VisualEtlNode } from './types.js';
import type {
    VisualEtlExecutionEvent,
    VisualEtlLogLevel,
    VisualEtlNodeRunStatus,
    VisualEtlNodeRunSummary,
    VisualEtlRunRecord,
    VisualEtlRunStatus,
    VisualEtlRunDetails
} from './executionLogTypes.js';

async function getWorkflowLogFolder(workflowId: string): Promise<string> {
    if (!/^[a-f0-9-]{36}$/i.test(workflowId)) throw new Error('Workflow ID không hợp lệ.');
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const root = path.resolve(path.dirname(active.manifestPath), 'etl', 'logs', workflowId);
    await fs.mkdir(root, { recursive: true });
    return root;
}

function runFolder(root: string, runId: string): string {
    return path.join(root, runId);
}

async function appendEvent(folder: string, event: VisualEtlExecutionEvent): Promise<void> {
    await fs.appendFile(path.join(folder, 'events.jsonl'), JSON.stringify(event) + '\n', 'utf8');
}

async function writeRunRecord(folder: string, record: VisualEtlRunRecord): Promise<void> {
    const target = path.join(folder, 'run.json');
    const temporary = target + '.tmp';
    await fs.writeFile(temporary, JSON.stringify(record, null, 2) + '\n', 'utf8');
    await fs.rename(temporary, target);
}

function createEvent(
    runId: string,
    eventType: VisualEtlExecutionEvent['eventType'],
    message: string,
    options: Partial<VisualEtlExecutionEvent> = {}
): VisualEtlExecutionEvent {
    return {
        eventId: randomUUID(),
        runId,
        timestamp: new Date().toISOString(),
        eventType,
        level: options.level ?? 'info',
        message,
        ...options
    };
}

/**
 * Creates mandatory, append-only execution history for every workflow run.
 * A workflow snapshot is stored with each run so later edits do not alter run history.
 */
export async function startVisualEtlRun(
    workflow: VisualEtlWorkflow,
    triggeredBy: VisualEtlRunRecord['triggeredBy'] = 'manual'
): Promise<VisualEtlRunRecord> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const root = await getWorkflowLogFolder(workflow.id);
    const runId = randomUUID();
    const folder = runFolder(root, runId);
    await fs.mkdir(folder, { recursive: false });
    const now = new Date().toISOString();
    const record: VisualEtlRunRecord = {
        formatVersion: 1,
        runId,
        workflowId: workflow.id,
        workflowName: workflow.name,
        projectId: active.manifest.id,
        status: 'running',
        startedAt: now,
        triggeredBy,
        nodeCount: workflow.nodes.length,
        workflowSnapshot: 'workflow.snapshot.json'
    };
    await fs.writeFile(path.join(folder, record.workflowSnapshot), JSON.stringify(workflow, null, 2) + '\n', 'utf8');
    await writeRunRecord(folder, record);
    await appendEvent(folder, createEvent(runId, 'run.started', `Workflow "${workflow.name}" started.`));
    return record;
}

async function getRunFolder(workflowId: string, runId: string): Promise<string> {
    const root = await getWorkflowLogFolder(workflowId);
    const folder = runFolder(root, runId);
    const resolved = path.resolve(folder);
    if (!resolved.startsWith(path.resolve(root) + path.sep)) throw new Error('Run ID không hợp lệ.');
    await fs.access(path.join(folder, 'run.json'));
    return folder;
}

export async function startVisualEtlNode(
    workflowId: string,
    runId: string,
    node: Pick<VisualEtlNode, 'id' | 'name' | 'type'>
): Promise<void> {
    const folder = await getRunFolder(workflowId, runId);
    await appendEvent(folder, createEvent(runId, 'node.started', `Node "${node.name}" started.`, {
        nodeId: node.id, nodeName: node.name, nodeType: node.type
    }));
}

export async function logVisualEtlNodeEvent(
    workflowId: string,
    runId: string,
    node: Pick<VisualEtlNode, 'id' | 'name' | 'type'>,
    message: string,
    level: VisualEtlLogLevel = 'info',
    details?: Record<string, string | number | boolean | null>
): Promise<void> {
    const folder = await getRunFolder(workflowId, runId);
    await appendEvent(folder, createEvent(runId, 'node.log', message, {
        nodeId: node.id, nodeName: node.name, nodeType: node.type, level, details
    }));
}

export async function logVisualEtlNodeProgress(
    workflowId: string,
    runId: string,
    node: Pick<VisualEtlNode, 'id' | 'name' | 'type'>,
    message: string,
    metrics: { rowsRead?: number; rowsWritten?: number; details?: Record<string, string | number | boolean | null> } = {}
): Promise<void> {
    const folder = await getRunFolder(workflowId, runId);
    await appendEvent(folder, createEvent(runId, 'node.progress', message, {
        nodeId: node.id, nodeName: node.name, nodeType: node.type,
        rowsRead: metrics.rowsRead, rowsWritten: metrics.rowsWritten, details: metrics.details
    }));
}

export async function finishVisualEtlNode(
    workflowId: string,
    runId: string,
    node: Pick<VisualEtlNode, 'id' | 'name' | 'type'>,
    status: VisualEtlNodeRunStatus,
    metrics: { rowsRead?: number; rowsWritten?: number; durationMs?: number; errorMessage?: string; details?: Record<string, string | number | boolean | null> } = {}
): Promise<void> {
    const folder = await getRunFolder(workflowId, runId);
    const eventType = status === 'succeeded' ? 'node.completed' : status === 'failed' ? 'node.failed' : 'node.skipped';
    await appendEvent(folder, createEvent(runId, eventType, status === 'failed' ? 'Node failed.' : status === 'skipped' ? 'Node skipped.' : 'Node completed.', {
        nodeId: node.id, nodeName: node.name, nodeType: node.type,
        level: status === 'failed' ? 'error' : 'info',
        rowsRead: metrics.rowsRead, rowsWritten: metrics.rowsWritten,
        durationMs: metrics.durationMs,
        details: { ...(metrics.details ?? {}), ...(metrics.errorMessage ? { errorMessage: metrics.errorMessage } : {}) }
    }));
}

export async function finishVisualEtlRun(
    workflowId: string,
    runId: string,
    status: Exclude<VisualEtlRunStatus, 'running'>
): Promise<void> {
    const folder = await getRunFolder(workflowId, runId);
    const record = JSON.parse(await fs.readFile(path.join(folder, 'run.json'), 'utf8')) as VisualEtlRunRecord;
    if (record.status !== 'running') throw new Error('Workflow Run đã kết thúc.');
    const finishedAt = new Date().toISOString();
    const durationMs = Math.max(0, Date.parse(finishedAt) - Date.parse(record.startedAt));
    const eventType = status === 'succeeded' ? 'run.completed' : status === 'failed' ? 'run.failed' : 'run.cancelled';
    await appendEvent(folder, createEvent(runId, eventType, `Workflow ${status}.`, { durationMs, level: status === 'failed' ? 'error' : 'info' }));
    record.status = status;
    record.finishedAt = finishedAt;
    record.durationMs = durationMs;
    const events = await readEvents(folder);
    const nodeStates = new Map<string, string>();
    for (const event of events) {
        if (event.nodeId && ['node.completed', 'node.failed', 'node.skipped'].includes(event.eventType)) {
            nodeStates.set(event.nodeId, event.eventType);
        }
    }
    record.succeededNodeCount = [...nodeStates.values()].filter(value => value === 'node.completed').length;
    record.failedNodeCount = [...nodeStates.values()].filter(value => value === 'node.failed').length;
    await writeRunRecord(folder, record);
}

async function readEvents(folder: string): Promise<VisualEtlExecutionEvent[]> {
    let content: string;
    try { content = await fs.readFile(path.join(folder, 'events.jsonl'), 'utf8'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error; }
    const events: VisualEtlExecutionEvent[] = [];
    for (const line of content.split(/\r?\n/)) {
        if (!line.trim()) continue;
        try { events.push(JSON.parse(line) as VisualEtlExecutionEvent); } catch { /* Ignore an incomplete trailing record. */ }
    }
    return events;
}

export async function getVisualEtlRunDetails(workflowId: string, runId: string): Promise<VisualEtlRunDetails> {
    const folder = await getRunFolder(workflowId, runId);
    const run = JSON.parse(await fs.readFile(path.join(folder, 'run.json'), 'utf8')) as VisualEtlRunRecord;
    const events = await readEvents(folder);
    const nodes = new Map<string, VisualEtlNodeRunSummary>();
    for (const event of events) {
        if (!event.nodeId) continue;
        const current = nodes.get(event.nodeId) ?? {
            nodeId: event.nodeId,
            nodeName: event.nodeName ?? event.nodeId,
            nodeType: event.nodeType ?? 'unknown',
            status: 'running' as VisualEtlNodeRunStatus,
            startedAt: event.timestamp
        };
        if (event.eventType === 'node.started') {
            current.status = 'running';
            current.startedAt = event.timestamp;
        } else if (event.eventType === 'node.progress') {
            if (event.rowsRead !== undefined) current.rowsRead = (current.rowsRead ?? 0) + event.rowsRead;
            if (event.rowsWritten !== undefined) current.rowsWritten = (current.rowsWritten ?? 0) + event.rowsWritten;
        } else if (event.eventType === 'node.completed' || event.eventType === 'node.failed' || event.eventType === 'node.skipped') {
            current.status = event.eventType === 'node.completed' ? 'succeeded' : event.eventType === 'node.failed' ? 'failed' : 'skipped';
            current.finishedAt = event.timestamp;
            current.durationMs = event.durationMs;
            if (event.rowsRead !== undefined) current.rowsRead = event.rowsRead;
            if (event.rowsWritten !== undefined) current.rowsWritten = event.rowsWritten;
            if (event.details?.errorMessage) current.errorMessage = String(event.details.errorMessage);
        }
        nodes.set(event.nodeId, current);
    }
    return { run, nodes: [...nodes.values()], events };
}

export async function listVisualEtlRuns(workflowId: string): Promise<VisualEtlRunRecord[]> {
    const root = await getWorkflowLogFolder(workflowId);
    const entries = await fs.readdir(root, { withFileTypes: true });
    const runs: VisualEtlRunRecord[] = [];
    for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        try {
            const record = JSON.parse(await fs.readFile(path.join(root, entry.name, 'run.json'), 'utf8')) as VisualEtlRunRecord;
            if (record.formatVersion === 1 && record.workflowId === workflowId) runs.push(record);
        } catch { /* Ignore incomplete run folders. */ }
    }
    return runs.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

/**
 * Required execution wrapper for every ETL node executor.
 * The executor must return row metrics when available; failures are logged and rethrown.
 * Do not include credentials or raw parameter values in log messages/details.
 */
export async function executeVisualEtlNodeWithLogging<T>(
    workflowId: string,
    runId: string,
    node: Pick<VisualEtlNode, 'id' | 'name' | 'type'>,
    executor: () => Promise<T>
): Promise<T> {
    const startedAt = Date.now();
    await startVisualEtlNode(workflowId, runId, node);
    try {
        const result = await executor();
        const metrics = result as { rowsRead?: number; rowsWritten?: number };
        await finishVisualEtlNode(workflowId, runId, node, 'succeeded', {
            rowsRead: metrics.rowsRead,
            rowsWritten: metrics.rowsWritten,
            durationMs: Math.max(0, Date.now() - startedAt)
        });
        return result;
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await finishVisualEtlNode(workflowId, runId, node, 'failed', {
            durationMs: Math.max(0, Date.now() - startedAt),
            errorMessage: message
        });
        throw error;
    }
}

/** Mandatory append-only block lifecycle logging. Never include row values or credentials. */
export async function logVisualEtlBlockEvent(
    workflowId: string,
    runId: string,
    eventType: Extract<VisualEtlExecutionEvent['eventType'], `block.${string}`>,
    message: string,
    details: Record<string, string | number | boolean | null | undefined>
): Promise<void> {
    const folder = await getRunFolder(workflowId, runId);
    const safeDetails: Record<string, string | number | boolean | null> = {};
    for (const [key, value] of Object.entries(details)) {
        if (value !== undefined) safeDetails[key] = value;
    }
    await appendEvent(folder, createEvent(runId, eventType, message, {
        level: 'info',
        details: safeDetails
    }));
}
