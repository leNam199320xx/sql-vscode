import * as fs from 'fs/promises';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { getActiveProject } from '../projects/projectService.js';
import type { ProjectTableResource, ProjectSqlResource } from '../projects/projectService.js';
import type { VisualEtlWorkflow, VisualEtlValidationIssue } from './types.js';

async function getEtlFolder(): Promise<string> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const folder = path.join(path.dirname(active.manifestPath), 'etl');
    await fs.mkdir(folder, { recursive: true });
    return folder;
}

function safeFileName(value: string): string {
    const result = value.trim().replace(/[<>:"/\\|?*]/g, '-').replace(/[. ]+$/g, '');
    if (!result || result === '.' || result === '..') throw new Error('Tên Workflow không hợp lệ.');
    return result;
}

export async function listVisualEtlWorkflows(): Promise<VisualEtlWorkflow[]> {
    const folder = await getEtlFolder();
    const entries = await fs.readdir(folder, { withFileTypes: true });
    const workflows: VisualEtlWorkflow[] = [];
    for (const entry of entries) {
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue;
        try {
            const workflow = JSON.parse(await fs.readFile(path.join(folder, entry.name), 'utf8')) as VisualEtlWorkflow;
            if (workflow.formatVersion === 1 && workflow.id && workflow.name && Array.isArray(workflow.nodes) && Array.isArray(workflow.edges)) {
                workflows.push(workflow);
            }
        } catch { /* Ignore unrelated or invalid JSON files in etl/. */ }
    }
    return workflows.sort((a, b) => a.name.localeCompare(b.name));
}

export async function createVisualEtlWorkflow(name: string): Promise<VisualEtlWorkflow> {
    const folder = await getEtlFolder();
    const safeName = safeFileName(name);
    const now = new Date().toISOString();
    const workflow: VisualEtlWorkflow = {
        formatVersion: 1,
        id: randomUUID(),
        name: safeName,
        createdAt: now,
        updatedAt: now,
        nodes: [],
        edges: []
    };
    const filePath = path.join(folder, safeName + '.json');
    await fs.writeFile(filePath, JSON.stringify(workflow, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
    return workflow;
}

export async function getVisualEtlWorkflow(workflowId: string): Promise<{ workflow: VisualEtlWorkflow; filePath: string }> {
    const folder = await getEtlFolder();
    const entries = await fs.readdir(folder, { withFileTypes: true });
    for (const entry of entries) {
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue;
        const filePath = path.join(folder, entry.name);
        try {
            const workflow = JSON.parse(await fs.readFile(filePath, 'utf8')) as VisualEtlWorkflow;
            if (workflow.id === workflowId && workflow.formatVersion === 1) return { workflow, filePath };
        } catch { /* Ignore invalid files. */ }
    }
    throw new Error('Không tìm thấy Visual ETL Workflow.');
}

export async function renameVisualEtlWorkflow(workflowId: string, newName: string): Promise<void> {
    const { workflow, filePath } = await getVisualEtlWorkflow(workflowId);
    const safeName = safeFileName(newName);
    const target = path.join(path.dirname(filePath), safeName + '.json');
    if (path.resolve(target) !== path.resolve(filePath)) {
        try { await fs.access(target); throw new Error('Tên Workflow đã tồn tại.'); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    }
    workflow.name = safeName;
    workflow.updatedAt = new Date().toISOString();
    await fs.writeFile(target, JSON.stringify(workflow, null, 2) + '\n', 'utf8');
    if (path.resolve(target) !== path.resolve(filePath)) await fs.unlink(filePath);
}

export async function deleteVisualEtlWorkflow(workflowId: string): Promise<void> {
    const { filePath } = await getVisualEtlWorkflow(workflowId);
    await fs.unlink(filePath);
}

export async function validateVisualEtlWorkflow(workflow: VisualEtlWorkflow): Promise<VisualEtlValidationIssue[]> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const issues: VisualEtlValidationIssue[] = [];
    const nodeIds = new Set<string>();
    const edgeIds = new Set<string>();
    const nodesById = new Map(workflow.nodes.map(node => [node.id, node]));
    for (const node of workflow.nodes) {
        if (!node.id || nodeIds.has(node.id)) issues.push({ code: 'duplicate-node-id', message: 'Node ID bị trống hoặc trùng lặp.', nodeId: node.id });
        nodeIds.add(node.id);
        if (!node.name.trim()) issues.push({ code: 'empty-node-name', message: 'Node chưa có tên.', nodeId: node.id });
        if (node.type === 'source') {
            const exists = node.config.resourceType === 'sqlFile'
                ? active.manifest.sqlFiles.some((resource: ProjectSqlResource) => resource.id === node.config.resourceId)
                : active.manifest.tables.some((resource: ProjectTableResource) => resource.id === node.config.resourceId && resource.objectType === node.config.resourceType);
            if (!exists) issues.push({ code: 'missing-source-resource', message: 'Source đang tham chiếu Resource không còn trong Project.', nodeId: node.id });
        }
    }
    for (const edge of workflow.edges) {
        if (!edge.id || edgeIds.has(edge.id)) issues.push({ code: 'duplicate-edge-id', message: 'Edge ID bị trống hoặc trùng lặp.', edgeId: edge.id });
        edgeIds.add(edge.id);
        if (!nodesById.has(edge.sourceNodeId) || !nodesById.has(edge.targetNodeId)) {
            issues.push({ code: 'missing-edge-endpoint', message: 'Edge tham chiếu Node không tồn tại.', edgeId: edge.id });
        }
        if (edge.sourceNodeId === edge.targetNodeId) issues.push({ code: 'self-loop', message: 'Không cho phép Edge nối Node với chính nó.', edgeId: edge.id });
    }
    for (const node of workflow.nodes) {
        const incoming = workflow.edges.filter(edge => edge.targetNodeId === node.id).length;
        const outgoing = workflow.edges.filter(edge => edge.sourceNodeId === node.id).length;
        if (node.type === 'source' && incoming > 0) issues.push({ code: 'source-has-input', message: 'Source không được có đầu vào.', nodeId: node.id });
        if (node.type === 'destination' && outgoing > 0) issues.push({ code: 'destination-has-output', message: 'Destination không được có đầu ra.', nodeId: node.id });
        if (node.type === 'join' && incoming < 2) issues.push({ code: 'join-input-count', message: 'Join cần ít nhất hai đầu vào.', nodeId: node.id });
    }
    return issues;
}

export async function saveVisualEtlWorkflow(workflow: VisualEtlWorkflow): Promise<void> {
    const { filePath, workflow: current } = await getVisualEtlWorkflow(workflow.id);
    if (workflow.formatVersion !== 1 || !Array.isArray(workflow.nodes) || !Array.isArray(workflow.edges)) {
        throw new Error('Workflow không đúng định dạng.');
    }
    workflow.createdAt = current.createdAt;
    workflow.updatedAt = new Date().toISOString();
    await fs.writeFile(filePath, JSON.stringify(workflow, null, 2) + '\n', 'utf8');
}
