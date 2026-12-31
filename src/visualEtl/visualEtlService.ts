import * as fs from 'fs/promises';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { getActiveProject } from '../projects/projectService.js';
import type { ProjectTableResource } from '../projects/projectService.js';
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
    const groupIds = new Set<string>();
    for (const group of workflow.groups ?? []) {
        if (!group.id || groupIds.has(group.id)) {
            issues.push({ code: 'duplicate-group-id', message: 'Group ID bị trống hoặc trùng lặp.' });
        }
        groupIds.add(group.id);
        if (!group.name?.trim()) issues.push({ code: 'empty-group-name', message: 'Tên Node Group không được để trống.' });
    }
    const nodesById = new Map(workflow.nodes.map(node => [node.id, node]));
    for (const node of workflow.nodes) {
        if (!node.id || nodeIds.has(node.id)) issues.push({ code: 'duplicate-node-id', message: 'Node ID bị trống hoặc trùng lặp.', nodeId: node.id });
        nodeIds.add(node.id);
        if (node.groupId && !groupIds.has(node.groupId)) {
            issues.push({ code: 'missing-node-group', message: 'Node tham chiếu đến Group không tồn tại.', nodeId: node.id });
        }
        if (!node.name.trim()) issues.push({ code: 'empty-node-name', message: 'Node chưa có tên.', nodeId: node.id });
        if (node.type === 'transform') {
            if (node.config.operation === 'aggregate') {
                const aggregates = node.config.aggregates ?? [];
                if (!aggregates.length) {
                    issues.push({ code: 'aggregate-empty', message: 'Aggregate cần ít nhất một phép tính.', nodeId: node.id });
                }
                const outputNames = [...(node.config.groupBy ?? []), ...aggregates.map(item => item.outputColumn)];
                if (outputNames.some(name => !name.trim()) || new Set(outputNames).size !== outputNames.length) {
                    issues.push({ code: 'aggregate-output-columns', message: 'Tên cột đầu ra Aggregate không được trống hoặc trùng nhau.', nodeId: node.id });
                }
                for (const item of aggregates) {
                    if (item.operation !== 'count' && item.column === '*') {
                        issues.push({ code: 'aggregate-star-operation', message: 'Chỉ COUNT mới được sử dụng cột *.', nodeId: node.id });
                    }
                    if (!['sum', 'count', 'min', 'max', 'avg'].includes(item.operation)) {
                        issues.push({ code: 'aggregate-operation', message: 'Phép tính Aggregate không được hỗ trợ.', nodeId: node.id });
                    }
                }
            }
            if (node.config.operation === 'derive') {
                const derivedColumns = node.config.derivedColumns ?? [];
                const names = derivedColumns.map(item => item.outputColumn);
                if (!derivedColumns.length || names.some(name => !name.trim()) || new Set(names).size !== names.length) {
                    issues.push({ code: 'derive-output-columns', message: 'Derive cần cột tính toán có tên hợp lệ và không trùng nhau.', nodeId: node.id });
                }
                for (const item of derivedColumns) {
                    if (!item.expression.trim()) issues.push({ code: 'derive-empty-expression', message: `Biểu thức của cột "${item.outputColumn}" không được để trống.`, nodeId: node.id });
                }
            }
            if (node.config.operation === 'sort') {
                const sortBy = node.config.sortBy ?? [];
                if (!sortBy.length) {
                    issues.push({ code: 'sort-columns-empty', message: 'Sort cần ít nhất một cột sắp xếp.', nodeId: node.id });
                }
                const sortNames = sortBy.map(item => item.column);
                if (sortNames.some(name => !name.trim()) || new Set(sortNames).size !== sortNames.length) {
                    issues.push({ code: 'sort-columns-invalid', message: 'Cột Sort không được trống hoặc khai báo trùng.', nodeId: node.id });
                }
                for (const item of sortBy) {
                    if (item.direction !== 'asc' && item.direction !== 'desc') {
                        issues.push({ code: 'sort-direction-invalid', message: 'Sort direction chỉ nhận asc hoặc desc.', nodeId: node.id });
                    }
                }
            }
            if (node.config.operation === 'filter' && (node.config.filters ?? []).length === 0) {
                issues.push({ code: 'transform-filter-empty', message: 'Filter Transform cần ít nhất một điều kiện.', nodeId: node.id });
            }
        }
        if (node.type === 'source') {
            const resource = active.manifest.tables.find((item: ProjectTableResource) => item.id === node.config.resourceId);
            if (!resource || resource.objectType !== 'table') {
                issues.push({ code: 'invalid-source-resource', message: 'Source chỉ được tham chiếu Table Resource có trong Project.', nodeId: node.id });
            } else {
                const availableColumns = resource.metadata?.columns?.map(column => column.columnName);
                if (node.config.selectedColumns?.length && availableColumns) {
                    for (const column of node.config.selectedColumns) {
                        if (!availableColumns.includes(column)) {
                            issues.push({ code: 'missing-source-column', message: `Cột "${column}" không tồn tại trong Table Source.`, nodeId: node.id });
                        }
                    }
                }
                for (const filter of node.config.filters ?? []) {
                    if (!filter.id || !filter.column) {
                        issues.push({ code: 'invalid-source-filter', message: 'Filter phải có ID và tên cột.', nodeId: node.id });
                    } else if (availableColumns && !availableColumns.includes(filter.column)) {
                        issues.push({ code: 'missing-filter-column', message: `Cột lọc "${filter.column}" không tồn tại trong Table Source.`, nodeId: node.id });
                    }
                    if (['isNull', 'isNotNull'].includes(filter.operator) && (filter.value !== undefined || filter.values?.length)) {
                        issues.push({ code: 'invalid-null-filter', message: 'Filter IS NULL / IS NOT NULL không nhận giá trị.', nodeId: node.id });
                    }
                    if (filter.operator === 'between' && (filter.value === undefined || filter.secondValue === undefined)) {
                        issues.push({ code: 'invalid-between-filter', message: 'Filter BETWEEN cần đủ hai giá trị.', nodeId: node.id });
                    }
                    if (['in', 'notIn'].includes(filter.operator) && !filter.values?.length) {
                        issues.push({ code: 'empty-in-filter', message: 'Filter IN / NOT IN cần ít nhất một giá trị.', nodeId: node.id });
                    }
                }
                for (const sort of node.config.orderBy ?? []) {
                    if (availableColumns && !availableColumns.includes(sort.column)) {
                        issues.push({ code: 'missing-sort-column', message: `Cột sắp xếp "${sort.column}" không tồn tại trong Table Source.`, nodeId: node.id });
                    }
                }
                if (node.config.rowLimit !== undefined && (!Number.isInteger(node.config.rowLimit) || node.config.rowLimit < 1 || node.config.rowLimit > 10000000)) {
                    issues.push({ code: 'invalid-source-row-limit', message: 'Row limit phải là số nguyên từ 1 đến 10.000.000.', nodeId: node.id });
                }
            }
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
        if (node.type === 'destination') {
            const incomingNodeIds = [...new Set(workflow.edges.filter(edge => edge.targetNodeId === node.id).map(edge => edge.sourceNodeId))];
            if (incomingNodeIds.length !== 1) {
                issues.push({ code: 'destination-input', message: 'Destination cần chính xác một nhánh đầu vào.', nodeId: node.id });
            }
            if (!node.config.connectionKey || !active.manifest.connections.some(connection => connection.connectionKey === node.config.connectionKey)) {
                issues.push({ code: 'destination-connection', message: 'Destination phải tham chiếu Connection đã thêm vào Project.', nodeId: node.id });
            }
            if (!node.config.table?.trim() || /[./\\]/.test(node.config.table)) {
                issues.push({ code: 'destination-table', message: 'Destination cần tên bảng hợp lệ; khai báo schema riêng.', nodeId: node.id });
            }
            if (!['append', 'replace', 'upsert'].includes(node.config.writeMode)) {
                issues.push({ code: 'destination-mode', message: 'Write mode của Destination không hợp lệ.', nodeId: node.id });
            }
            if (node.config.batchSize !== undefined && (!Number.isInteger(node.config.batchSize) || node.config.batchSize < 1 || node.config.batchSize > 10000)) {
                issues.push({ code: 'destination-batch-size', message: 'Batch size phải nằm trong khoảng 1–10.000.', nodeId: node.id });
            }
            if (workflow.edges.some(edge => edge.sourceNodeId === node.id)) {
                issues.push({ code: 'destination-terminal', message: 'Destination là node cuối và không thể có nhánh đầu ra.', nodeId: node.id });
            }
            if (node.config.writeMode === 'upsert' && !(node.config.keyColumns?.length)) {
                issues.push({ code: 'destination-upsert-keys', message: 'Upsert cần khai báo Primary Key hoặc Unique Key.', nodeId: node.id });
            }
            if (node.config.keyColumns && new Set(node.config.keyColumns.map(key => key.toLowerCase())).size !== node.config.keyColumns.length) {
                issues.push({ code: 'destination-upsert-keys-duplicate', message: 'Upsert keyColumns không được trùng.', nodeId: node.id });
            }
            if (node.config.columnMappings) {
                const sourceNames = node.config.columnMappings.map(mapping => mapping.sourceColumn.trim().toLowerCase());
                const targetNames = node.config.columnMappings.map(mapping => mapping.targetColumn.trim().toLowerCase());
                if (node.config.columnMappings.some(mapping => !mapping.sourceColumn.trim() || !mapping.targetColumn.trim()) ||
                    new Set(sourceNames).size !== sourceNames.length || new Set(targetNames).size !== targetNames.length) {
                    issues.push({ code: 'destination-column-mappings', message: 'Column mapping không được trống hoặc trùng source/target.', nodeId: node.id });
                }
            }
        }
        if (node.type === 'join') {
            const joinKeys = node.config.keys ?? [];
            const incomingNodeIds = [...new Set(workflow.edges.filter(edge => edge.targetNodeId === node.id).map(edge => edge.sourceNodeId))];
            if (!['inner', 'left', 'right', 'full'].includes(node.config.joinType)) {
                issues.push({ code: 'join-type-invalid', message: 'Join type không hợp lệ.', nodeId: node.id });
            }
            if (incomingNodeIds.length !== 2) {
                issues.push({ code: 'join-input-branches', message: 'Join hiện yêu cầu chính xác hai nhánh đầu vào.', nodeId: node.id });
            }
            const leftId = node.config.leftInputNodeId ?? incomingNodeIds[0];
            const rightId = node.config.rightInputNodeId ?? incomingNodeIds.find(id => id !== leftId);
            if (!leftId || !rightId || leftId === rightId || !incomingNodeIds.includes(leftId) || !incomingNodeIds.includes(rightId)) {
                issues.push({ code: 'join-input-mapping', message: 'Join Left/Right phải tham chiếu đúng hai upstream node được nối vào.', nodeId: node.id });
            }
            if (!joinKeys.length) {
                issues.push({ code: 'join-keys-empty', message: 'Join cần ít nhất một cặp khóa Left/Right.', nodeId: node.id });
            }
            const pairs = joinKeys.map(key => key.leftColumn.trim() + '\u001f' + key.rightColumn.trim());
            if (joinKeys.some(key => !key.leftColumn.trim() || !key.rightColumn.trim()) || new Set(pairs).size !== pairs.length) {
                issues.push({ code: 'join-keys-invalid', message: 'Join keys không được trống hoặc khai báo trùng.', nodeId: node.id });
            }
        }
        if (node.type === 'source' && incoming > 0) issues.push({ code: 'source-has-input', message: 'Physical Source không được có đầu vào.', nodeId: node.id });
        if (node.type === 'subworkflowInput') {
            if (!node.config.portId?.trim()) issues.push({ code: 'subworkflow-input-port', message: 'Input Node cần portId hợp lệ.', nodeId: node.id });
            if (incoming > 0) issues.push({ code: 'subworkflow-input-has-input', message: 'Subworkflow Input không được có đầu vào.', nodeId: node.id });
            if (outgoing < 1) issues.push({ code: 'subworkflow-input-no-consumer', message: 'Subworkflow Input cần ít nhất một nhánh đầu ra.', nodeId: node.id });
        }
        if (node.type === 'subworkflowOutput') {
            if (!node.config.portId?.trim()) issues.push({ code: 'subworkflow-output-port', message: 'Output Node cần portId hợp lệ.', nodeId: node.id });
            if (incoming !== 1) issues.push({ code: 'subworkflow-output-input', message: 'Subworkflow Output cần chính xác một nhánh đầu vào.', nodeId: node.id });
            if (outgoing > 0) issues.push({ code: 'subworkflow-output-has-output', message: 'Subworkflow Output là node cuối.', nodeId: node.id });
        }
        if (node.type === 'transform' && incoming !== 1) issues.push({ code: 'transform-input-count', message: 'Transform cần đúng một đầu vào; nhiều block từ cùng upstream vẫn được hỗ trợ.', nodeId: node.id });
        if (node.type === 'derivedSource' && incoming !== 1) issues.push({ code: 'derived-source-input-count', message: 'Derived Source cần đúng một đầu vào từ Transform, Join hoặc node tạo dữ liệu.', nodeId: node.id });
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
    workflow.groups = (workflow.groups ?? []).filter(group => workflow.nodes.some(node => node.groupId === group.id));
    for (const node of workflow.nodes) {
        if (node.groupId && !workflow.groups.some(group => group.id === node.groupId)) delete node.groupId;
    }
    workflow.createdAt = current.createdAt;
    workflow.updatedAt = new Date().toISOString();
    await fs.writeFile(filePath, JSON.stringify(workflow, null, 2) + '\n', 'utf8');
}
