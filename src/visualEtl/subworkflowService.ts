import * as fs from 'fs/promises';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { getActiveProject } from '../projects/projectService.js';
import { getVisualEtlWorkflow } from './visualEtlService.js';
import type { VisualEtlSubworkflow, VisualEtlSubworkflowPort } from './types.js';

async function getSubworkflowFolder(): Promise<string> {
    const active = await getActiveProject();
    if (!active) throw new Error('Hãy mở một Project trước.');
    const folder = path.join(path.dirname(active.manifestPath), 'etl', 'subworkflows');
    await fs.mkdir(folder, { recursive: true });
    return folder;
}

function safeFileName(value: string): string {
    const result = value.trim().replace(/[<>:"/\\|?*]/g, '-').replace(/[. ]+$/g, '');
    if (!result || result === '.' || result === '..') throw new Error('Tên Subworkflow không hợp lệ.');
    return result;
}

function validatePorts(ports: VisualEtlSubworkflowPort[], label: string): void {
    const ids = new Set<string>();
    const names = new Set<string>();
    for (const port of ports) {
        const name = port.name.trim().toLocaleLowerCase();
        if (!port.id || ids.has(port.id)) throw new Error(label + ': Port ID bị trống hoặc trùng.');
        if (!name || names.has(name)) throw new Error(label + ': Tên Port bị trống hoặc trùng.');
        if (!port.dataType.trim()) throw new Error(label + ': Port cần khai báo dataType.');
        ids.add(port.id);
        names.add(name);
    }
}

export async function listVisualEtlSubworkflows(): Promise<VisualEtlSubworkflow[]> {
    const folder = await getSubworkflowFolder();
    const entries = await fs.readdir(folder, { withFileTypes: true });
    const result: VisualEtlSubworkflow[] = [];
    for (const entry of entries) {
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue;
        try {
            const item = JSON.parse(await fs.readFile(path.join(folder, entry.name), 'utf8')) as VisualEtlSubworkflow;
            if (item.formatVersion === 1 && item.id && item.name && item.workflow && Array.isArray(item.inputs) && Array.isArray(item.outputs)) result.push(item);
        } catch { /* Ignore unrelated or invalid files. */ }
    }
    return result.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getVisualEtlSubworkflow(subworkflowId: string): Promise<{ subworkflow: VisualEtlSubworkflow; filePath: string }> {
    const folder = await getSubworkflowFolder();
    const entries = await fs.readdir(folder, { withFileTypes: true });
    for (const entry of entries) {
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue;
        const filePath = path.join(folder, entry.name);
        try {
            const item = JSON.parse(await fs.readFile(filePath, 'utf8')) as VisualEtlSubworkflow;
            if (item.id === subworkflowId && item.formatVersion === 1) return { subworkflow: item, filePath };
        } catch { /* Ignore invalid files. */ }
    }
    throw new Error('Không tìm thấy Subworkflow.');
}

export async function createVisualEtlSubworkflow(sourceWorkflowId: string, name: string): Promise<VisualEtlSubworkflow> {
    const folder = await getSubworkflowFolder();
    const source = (await getVisualEtlWorkflow(sourceWorkflowId)).workflow;
    const safeName = safeFileName(name);
    const target = path.join(folder, safeName + '.json');
    try { await fs.access(target); throw new Error('Subworkflow cùng tên đã tồn tại.'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    const now = new Date().toISOString();
    const snapshot = JSON.parse(JSON.stringify(source)) as typeof source;
    const subworkflow: VisualEtlSubworkflow = {
        formatVersion: 1, id: randomUUID(), name: safeName, version: 1,
        createdAt: now, updatedAt: now, sourceWorkflowId,
        inputs: [], outputs: [], workflow: snapshot
    };
    await fs.writeFile(target, JSON.stringify(subworkflow, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
    return subworkflow;
}

export async function saveVisualEtlSubworkflow(subworkflow: VisualEtlSubworkflow): Promise<void> {
    const { filePath, subworkflow: current } = await getVisualEtlSubworkflow(subworkflow.id);
    if (subworkflow.formatVersion !== 1 || !Array.isArray(subworkflow.inputs) || !Array.isArray(subworkflow.outputs) || !subworkflow.workflow) {
        throw new Error('Subworkflow không đúng định dạng.');
    }
    validatePorts(subworkflow.inputs, 'Inputs');
    validatePorts(subworkflow.outputs, 'Outputs');
    const nodeIds = new Set(subworkflow.workflow.nodes.map(node => node.id));
    for (const port of [...subworkflow.inputs, ...subworkflow.outputs]) {
        if (port.nodeId && !nodeIds.has(port.nodeId)) throw new Error('Port "' + port.name + '" tham chiếu node không tồn tại.');
    }
    subworkflow.name = safeFileName(subworkflow.name);
    subworkflow.version = current.version + 1;
    subworkflow.createdAt = current.createdAt;
    subworkflow.updatedAt = new Date().toISOString();
    await fs.writeFile(filePath, JSON.stringify(subworkflow, null, 2) + '\n', 'utf8');
}

export async function renameVisualEtlSubworkflow(subworkflowId: string, name: string): Promise<void> {
    const { subworkflow, filePath } = await getVisualEtlSubworkflow(subworkflowId);
    const safeName = safeFileName(name);
    const target = path.join(path.dirname(filePath), safeName + '.json');
    if (path.resolve(target) !== path.resolve(filePath)) {
        try { await fs.access(target); throw new Error('Subworkflow cùng tên đã tồn tại.'); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    }
    subworkflow.name = safeName;
    subworkflow.version++;
    subworkflow.updatedAt = new Date().toISOString();
    await fs.writeFile(target, JSON.stringify(subworkflow, null, 2) + '\n', 'utf8');
    if (path.resolve(target) !== path.resolve(filePath)) await fs.unlink(filePath);
}

export async function deleteVisualEtlSubworkflow(subworkflowId: string): Promise<void> {
    const { filePath } = await getVisualEtlSubworkflow(subworkflowId);
    await fs.unlink(filePath);
}
