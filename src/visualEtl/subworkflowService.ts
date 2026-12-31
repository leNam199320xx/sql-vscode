import * as fs from 'fs/promises';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { getActiveProject } from '../projects/projectService.js';
import { getVisualEtlWorkflow, validateVisualEtlWorkflow } from './visualEtlService.js';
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
        if (port.columns !== undefined) {
            if (!Array.isArray(port.columns)) throw new Error(label + ': columns phải là một mảng.');
            const columnNames = new Set<string>();
            for (const column of port.columns) {
                const columnName = typeof column.name === 'string' ? column.name.trim().toLocaleLowerCase() : '';
                if (!columnName || columnNames.has(columnName)) throw new Error(label + ': Tên cột bị trống hoặc trùng.');
                if (typeof column.dataType !== 'string' || !column.dataType.trim()) throw new Error(label + ': Mỗi cột cần dataType.');
                if (column.nullable !== undefined && typeof column.nullable !== 'boolean') throw new Error(label + ': nullable phải là boolean.');
                columnNames.add(columnName);
            }
        }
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
    const validationIssues = await validateVisualEtlSubworkflow(subworkflow);
    if (validationIssues.length) throw new Error('Subworkflow chưa hợp lệ:\n' + validationIssues.map(issue => '- ' + issue.message).join('\n'));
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


export interface VisualEtlSubworkflowValidationIssue {
    code: string;
    message: string;
    portId?: string;
    nodeId?: string;
}

/** Validates both the public contract and the embedded workflow snapshot. */
export async function validateVisualEtlSubworkflow(
    subworkflow: VisualEtlSubworkflow
): Promise<VisualEtlSubworkflowValidationIssue[]> {
    const issues: VisualEtlSubworkflowValidationIssue[] = [];
    if (!subworkflow || subworkflow.formatVersion !== 1 || !subworkflow.workflow ||
        !Array.isArray(subworkflow.workflow.nodes) || !Array.isArray(subworkflow.workflow.edges)) {
        return [{ code: 'invalid-subworkflow', message: 'Subworkflow thiếu workflow graph hoặc sai formatVersion.' }];
    }
    if (!subworkflow.id?.trim() || !subworkflow.name?.trim()) {
        issues.push({ code: 'subworkflow-identity', message: 'Subworkflow cần ID và tên hợp lệ.' });
    }
    if (!Number.isInteger(subworkflow.version) || subworkflow.version < 1) {
        issues.push({ code: 'subworkflow-version', message: 'Version phải là số nguyên lớn hơn hoặc bằng 1.' });
    }

    const nodeIds = new Set(subworkflow.workflow.nodes.map(node => node.id));
    const allPortIds = new Set<string>();
    for (const [label, ports] of [['Input', subworkflow.inputs], ['Output', subworkflow.outputs]] as const) {
        if (!Array.isArray(ports)) {
            issues.push({ code: 'invalid-port-list', message: label + ' ports phải là một mảng.' });
            continue;
        }
        const names = new Set<string>();
        for (const port of ports) {
            const normalizedName = typeof port.name === 'string' ? port.name.trim().toLocaleLowerCase() : '';
            if (typeof port.id !== 'string' || !port.id.trim() || allPortIds.has(port.id)) {
                issues.push({ code: 'duplicate-port-id', message: label + ': Port ID bị trống hoặc trùng.', portId: port.id });
            } else {
                allPortIds.add(port.id);
            }
            if (!normalizedName || names.has(normalizedName)) {
                issues.push({ code: 'duplicate-port-name', message: label + ': Tên Port bị trống hoặc trùng.', portId: port.id });
            }
            names.add(normalizedName);
            if (typeof port.dataType !== 'string' || !port.dataType.trim()) {
                issues.push({ code: 'port-data-type', message: label + ': Port cần khai báo dataType.', portId: port.id });
            }
            if (port.columns !== undefined) {
                if (!Array.isArray(port.columns)) {
                    issues.push({ code: 'port-columns-invalid', message: label + ': columns phải là một mảng.', portId: port.id });
                } else {
                    const columnNames = new Set<string>();
                    for (const column of port.columns) {
                        const columnName = typeof column.name === 'string' ? column.name.trim().toLocaleLowerCase() : '';
                        if (!columnName || columnNames.has(columnName)) {
                            issues.push({ code: 'port-column-name', message: label + ': Tên cột bị trống hoặc trùng.', portId: port.id });
                        }
                        if (typeof column.dataType !== 'string' || !column.dataType.trim()) {
                            issues.push({ code: 'port-column-type', message: label + ': Mỗi cột cần dataType.', portId: port.id });
                        }
                        if (column.nullable !== undefined && typeof column.nullable !== 'boolean') {
                            issues.push({ code: 'port-column-nullable', message: label + ': nullable phải là boolean.', portId: port.id });
                        }
                        columnNames.add(columnName);
                    }
                }
            }
            if (port.required !== undefined && typeof port.required !== 'boolean') {
                issues.push({ code: 'port-required', message: label + ': required phải là boolean.', portId: port.id });
            }
            if (port.nodeId && !nodeIds.has(port.nodeId)) {
                issues.push({ code: 'port-node-missing', message: label + ': Port tham chiếu node không tồn tại.', portId: port.id, nodeId: port.nodeId });
            }
            if (port.column !== undefined && (!port.nodeId || !port.column.trim())) {
                issues.push({ code: 'port-column-binding', message: label + ': Khai báo column cần nodeId và tên cột hợp lệ.', portId: port.id, nodeId: port.nodeId });
            }
        }
    }

    const boundaryNodes = subworkflow.workflow.nodes.filter(node => node.type === 'subworkflowInput' || node.type === 'subworkflowOutput');
    const contracts = [
        ...subworkflow.inputs.map(port => ({ port, expectedType: 'subworkflowInput' as const, label: 'Input' })),
        ...subworkflow.outputs.map(port => ({ port, expectedType: 'subworkflowOutput' as const, label: 'Output' }))
    ];
    for (const { port, expectedType, label } of contracts) {
        const matches = boundaryNodes.filter(node => (node.type === 'subworkflowInput' || node.type === 'subworkflowOutput') && node.type === expectedType && node.config.portId === port.id);
        if (matches.length !== 1) {
            issues.push({ code: 'port-boundary-node-count', message: label + ' port "' + port.name + '" phải liên kết chính xác một boundary node có cùng portId.', portId: port.id });
        }
        if (port.nodeId && (!matches.some(node => node.id === port.nodeId))) {
            issues.push({ code: 'port-boundary-node-mismatch', message: label + ' port "' + port.name + '" không khớp nodeId đã khai báo.', portId: port.id, nodeId: port.nodeId });
        }
        if (matches.length === 1 && port.nodeId && matches[0].id !== port.nodeId) {
            issues.push({ code: 'port-node-binding-mismatch', message: label + ' port đang trỏ đến boundary node khác.', portId: port.id, nodeId: port.nodeId });
        }
    }
    for (const node of boundaryNodes) {
        const ports = node.type === 'subworkflowInput' ? subworkflow.inputs : subworkflow.outputs;
        if (!ports.some(port => port.id === node.config.portId)) {
            issues.push({ code: 'boundary-port-undeclared', message: 'Boundary node tham chiếu port chưa khai báo trong contract.', nodeId: node.id });
        }
    }

    try {
        const workflowIssues = await validateVisualEtlWorkflow(subworkflow.workflow);
        for (const issue of workflowIssues) {
            issues.push({
                code: 'workflow-' + issue.code,
                message: 'Workflow bên trong: ' + issue.message,
                nodeId: issue.nodeId
            });
        }
    } catch (error) {
        issues.push({
            code: 'workflow-validation-error',
            message: 'Không thể kiểm tra Workflow bên trong: ' + (error instanceof Error ? error.message : String(error))
        });
    }
    return issues;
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
