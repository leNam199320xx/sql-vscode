(function () {
    const vscode = acquireVsCodeApi();
    const byId = (id) => document.getElementById(id);
    const state = {
        workflow: null, resources: [], connections: [], selectedNodeId: null,
        selectedEdgeId: null, connectMode: false, connectFrom: null, dirty: false
    };
    const labels = {
        source: 'Physical Source', transform: 'Transform', join: 'Join',
        derivedSource: 'Derived Source', destination: 'Destination'
    };
    const symbols = { source: 'S', transform: 'T', join: 'J', derivedSource: 'D', destination: 'O' };

    function makeId() {
        return window.crypto && window.crypto.randomUUID
            ? window.crypto.randomUUID()
            : 'node-' + Date.now() + '-' + Math.random().toString(16).slice(2);
    }
    function clone(value) { return JSON.parse(JSON.stringify(value)); }
    function markDirty() {
        state.dirty = true;
        byId('saveState').textContent = 'Có thay đổi chưa lưu';
        byId('saveState').classList.add('dirty');
    }
    function clearDirty() {
        state.dirty = false;
        byId('saveState').textContent = 'Đã lưu';
        byId('saveState').classList.remove('dirty');
    }
    function nodeDefaults(type) {
        if (type === 'source') return { resourceId: state.resources[0] ? state.resources[0].id : '', selectedColumns: [], filters: [], filterLogic: 'and', orderBy: [], batchSize: 10000, partition: { strategy: 'auto' } };
        if (type === 'transform') return { operation: 'filter', filters: [], filterLogic: 'and' };
        if (type === 'join') return { joinType: 'inner', keys: [] };
        if (type === 'derivedSource') return { reuse: true, materialization: 'auto', description: '' };
        const provider = state.connections[0] ? state.connections[0].provider : 'mssql';
        return { connectionKey: state.connections[0] ? state.connections[0].connectionKey : '', schema: provider === 'mssql' ? 'dbo' : provider === 'postgres' ? 'public' : '', table: '', writeMode: 'append', batchSize: 500, keyColumns: [], columnMappings: [] };
    }
    function addNode(type, x, y, resourceId) {
        if (!labels[type]) return;
        const config = nodeDefaults(type);
        if (type === 'source' && resourceId) config.resourceId = resourceId;
        const resource = state.resources.find(item => item.id === config.resourceId);
        const node = {
            id: makeId(), type, name: type === 'source' && resource ? resource.table : labels[type],
            position: { x: Math.max(20, x || 80), y: Math.max(20, y || 80) }, config
        };
        state.workflow.nodes.push(node);
        state.selectedNodeId = node.id;
        state.selectedEdgeId = null;
        markDirty();
        render();
    }
    function nodeSummary(node) {
        const config = node.config || {};
        if (node.type === 'source') {
            const resource = state.resources.find(item => item.id === config.resourceId);
            return (resource ? resource.connectionName + ' / ' + resource.table : 'Chưa chọn Table Resource') +
                (config.batchSize ? ' · Batch ' + config.batchSize : '');
        }
        if (node.type === 'transform') return 'Operation: ' + (config.operation || '—');
        if (node.type === 'join') return (config.joinType || 'inner').toUpperCase() + ' · ' + ((config.keys || []).length) + ' key(s)';
        if (node.type === 'derivedSource') return 'Materialization: ' + (config.materialization || 'auto');
        const connection = state.connections.find(item => item.connectionKey === config.connectionKey);
        return (connection ? connection.name : 'Chưa chọn Connection') + ' / ' + (config.schema || '') + '.' + (config.table || 'Chưa chọn bảng') + ' · ' + (config.writeMode || 'append');
    }
    function renderResources() {
        const list = byId('resourceList');
        list.replaceChildren();
        const query = byId('resourceSearch').value.trim().toLowerCase();
        const resources = state.resources.filter(item =>
            (item.table + ' ' + item.connectionName).toLowerCase().includes(query));
        byId('resourceCount').textContent = String(resources.length);
        resources.forEach(resource => {
            const item = document.createElement('div');
            item.className = 'resource-item';
            item.draggable = true;
            item.dataset.resourceId = resource.id;
            const name = document.createElement('div');
            name.className = 'resource-name';
            name.textContent = resource.table;
            const meta = document.createElement('div');
            meta.className = 'resource-meta';
            meta.textContent = resource.connectionName + ' · ' + (resource.schema || 'default schema');
            item.append(name, meta);
            item.addEventListener('dragstart', event => {
                event.dataTransfer.setData('application/x-etl-resource-id', resource.id);
                event.dataTransfer.effectAllowed = 'copy';
            });
            item.addEventListener('click', () => addNode('source', 100 + state.workflow.nodes.length * 24, 100 + state.workflow.nodes.length * 18, resource.id));
            list.append(item);
        });
        if (!resources.length) {
            const empty = document.createElement('div');
            empty.className = 'property-empty';
            empty.textContent = 'Project chưa có Table Resource phù hợp. Hãy thêm Table vào Project trước.';
            list.append(empty);
        }
    }
    function renderNodes() {
        const layer = byId('nodeLayer');
        layer.replaceChildren();
        state.workflow.nodes.forEach(node => {
            const card = document.createElement('article');
            card.className = 'node-card' + (node.id === state.selectedNodeId ? ' selected' : '') +
                (state.connectFrom === node.id ? ' connect-source' : '');
            card.style.left = (node.position && node.position.x || 80) + 'px';
            card.style.top = (node.position && node.position.y || 80) + 'px';
            card.draggable = true;
            card.dataset.nodeId = node.id;
            const head = document.createElement('div');
            head.className = 'node-head';
            const symbol = document.createElement('span');
            symbol.className = 'node-symbol ' + (node.type === 'derivedSource' ? 'derived' : node.type);
            symbol.textContent = symbols[node.type] || '?';
            const title = document.createElement('span');
            title.className = 'node-title';
            title.textContent = node.name;
            const type = document.createElement('span');
            type.className = 'node-type';
            type.textContent = node.type === 'derivedSource' ? 'DERIVED' : node.type.toUpperCase();
            head.append(symbol, title, type);
            const body = document.createElement('div');
            body.className = 'node-body';
            body.textContent = nodeSummary(node);
            const input = document.createElement('span');
            input.className = 'node-port in';
            const output = document.createElement('span');
            output.className = 'node-port out';
            card.append(head, body, input, output);
            card.addEventListener('click', event => {
                event.stopPropagation();
                if (state.connectMode) { handleConnectClick(node.id); return; }
                state.selectedNodeId = node.id;
                state.selectedEdgeId = null;
                render();
            });
            card.addEventListener('dragstart', event => {
                event.dataTransfer.setData('application/x-etl-node-id', node.id);
                event.dataTransfer.effectAllowed = 'move';
            });
            layer.append(card);
        });
        byId('emptyCanvas').classList.toggle('hidden', state.workflow.nodes.length > 0);
        byId('nodeCount').textContent = state.workflow.nodes.length + ' nodes · ' + state.workflow.edges.length + ' edges';
        renderEdges();
    }
    function renderEdges() {
        const svg = byId('edgeLayer');
        svg.replaceChildren();
        state.workflow.edges.forEach(edge => {
            const source = state.workflow.nodes.find(node => node.id === edge.sourceNodeId);
            const target = state.workflow.nodes.find(node => node.id === edge.targetNodeId);
            if (!source || !target) return;
            const sx = (source.position.x || 0) + 228;
            const sy = (source.position.y || 0) + 47;
            const tx = target.position.x || 0;
            const ty = (target.position.y || 0) + 47;
            const bend = Math.max(55, Math.abs(tx - sx) * .45);
            const d = 'M ' + sx + ' ' + sy + ' C ' + (sx + bend) + ' ' + sy + ', ' + (tx - bend) + ' ' + ty + ', ' + tx + ' ' + ty;
            const visible = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            visible.setAttribute('d', d);
            visible.setAttribute('class', 'edge-path' + (edge.id === state.selectedEdgeId ? ' selected' : ''));
            const hit = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            hit.setAttribute('d', d);
            hit.setAttribute('class', 'edge-hit');
            hit.addEventListener('click', () => {
                state.selectedEdgeId = edge.id;
                state.selectedNodeId = null;
                renderProperties();
                renderEdges();
            });
            svg.append(visible, hit);
        });
    }
    function renderProperties() {
        const node = state.workflow.nodes.find(item => item.id === state.selectedNodeId);
        byId('propertyEmpty').classList.toggle('hidden', Boolean(node));
        byId('propertyEditor').classList.toggle('hidden', !node);
        byId('deleteEdgeBtn').disabled = !state.selectedEdgeId;
        if (!node) return;
        byId('nodeName').value = node.name || '';
        byId('nodeConfig').value = JSON.stringify(node.config || {}, null, 2);
        byId('propertyError').classList.add('hidden');
        byId('sourceResourceField').classList.toggle('hidden', node.type !== 'source');
        byId('destinationConnectionField').classList.toggle('hidden', node.type !== 'destination');
        if (node.type === 'source') {
            const select = byId('sourceResource');
            select.replaceChildren();
            state.resources.forEach(resource => {
                const option = document.createElement('option');
                option.value = resource.id;
                option.textContent = resource.connectionName + ' / ' + resource.table;
                select.append(option);
            });
            select.value = node.config.resourceId || '';
        }
        if (node.type === 'destination') {
            const select = byId('destinationConnection');
            select.replaceChildren();
            state.connections.forEach(connection => {
                const option = document.createElement('option');
                option.value = connection.connectionKey;
                option.textContent = connection.name + ' · ' + connection.provider;
                select.append(option);
            });
            select.value = node.config.connectionKey || '';
        }
    }
    function render() {
        renderNodes();
        renderProperties();
        byId('canvasHint').textContent = state.connectMode
            ? (state.connectFrom ? 'Chọn node đích để tạo kết nối.' : 'Chọn node nguồn, sau đó chọn node đích.')
            : 'Kéo node vào vùng thiết kế; kéo node để sắp xếp; dùng Connect để nối nhánh.';
    }
    function applySelectedConfig() {
        const node = state.workflow.nodes.find(item => item.id === state.selectedNodeId);
        if (!node) return true;
        try {
            const config = JSON.parse(byId('nodeConfig').value || '{}');
            if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Config phải là một JSON object.');
            const name = byId('nodeName').value.trim();
            if (!name) throw new Error('Tên node không được để trống.');
            node.name = name;
            node.config = config;
            markDirty();
            byId('propertyError').classList.add('hidden');
            renderNodes();
            return true;
        } catch (error) {
            byId('propertyError').textContent = error.message;
            byId('propertyError').classList.remove('hidden');
            return false;
        }
    }
    function handleConnectClick(nodeId) {
        if (!state.connectFrom) {
            state.connectFrom = nodeId;
            renderNodes();
            return;
        }
        if (state.connectFrom === nodeId) {
            state.connectFrom = null;
            renderNodes();
            return;
        }
        const exists = state.workflow.edges.some(edge => edge.sourceNodeId === state.connectFrom && edge.targetNodeId === nodeId);
        if (!exists) {
            state.workflow.edges.push({ id: makeId(), sourceNodeId: state.connectFrom, targetNodeId: nodeId });
            markDirty();
        }
        state.connectFrom = null;
        state.connectMode = false;
        byId('connectBtn').classList.remove('connecting');
        render();
    }
    function canvasPoint(event) {
        const rect = byId('canvas').getBoundingClientRect();
        const viewport = byId('canvasViewport');
        return { x: event.clientX - rect.left + viewport.scrollLeft, y: event.clientY - rect.top + viewport.scrollTop };
    }
    function save() {
        if (!applySelectedConfig()) return;
        vscode.postMessage({ command: 'save', workflow: clone(state.workflow) });
    }

    byId('resourceSearch').addEventListener('input', renderResources);
    document.querySelectorAll('.palette-node').forEach(button => {
        button.addEventListener('click', () => {
            const viewport = byId('canvasViewport');
            addNode(button.dataset.nodeType, viewport.scrollLeft + 120 + state.workflow.nodes.length * 16, viewport.scrollTop + 100 + state.workflow.nodes.length * 14);
        });
        button.addEventListener('dragstart', event => {
            event.dataTransfer.setData('application/x-etl-node-type', button.dataset.nodeType);
            event.dataTransfer.effectAllowed = 'copy';
        });
    });
    byId('canvas').addEventListener('dragover', event => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; });
    byId('canvas').addEventListener('drop', event => {
        event.preventDefault();
        const point = canvasPoint(event);
        const resourceId = event.dataTransfer.getData('application/x-etl-resource-id');
        const nodeType = event.dataTransfer.getData('application/x-etl-node-type');
        const movingId = event.dataTransfer.getData('application/x-etl-node-id');
        if (movingId) {
            const node = state.workflow.nodes.find(item => item.id === movingId);
            if (node) {
                node.position = { x: Math.max(20, point.x - 110), y: Math.max(20, point.y - 25) };
                markDirty();
                renderNodes();
            }
        } else if (resourceId) addNode('source', point.x - 110, point.y - 25, resourceId);
        else if (nodeType) addNode(nodeType, point.x - 110, point.y - 25);
    });
    byId('canvas').addEventListener('click', () => {
        if (state.connectMode) {
            state.connectMode = false;
            state.connectFrom = null;
            byId('connectBtn').classList.remove('connecting');
            render();
        } else {
            state.selectedNodeId = null;
            state.selectedEdgeId = null;
            renderProperties();
            renderEdges();
        }
    });
    byId('connectBtn').addEventListener('click', () => {
        state.connectMode = !state.connectMode;
        state.connectFrom = null;
        byId('connectBtn').classList.toggle('connecting', state.connectMode);
        render();
    });
    byId('deleteEdgeBtn').addEventListener('click', () => {
        if (!state.selectedEdgeId) return;
        state.workflow.edges = state.workflow.edges.filter(edge => edge.id !== state.selectedEdgeId);
        state.selectedEdgeId = null;
        markDirty();
        render();
    });
    byId('applyConfigBtn').addEventListener('click', () => applySelectedConfig());
    byId('nodeName').addEventListener('change', markDirty);
    byId('sourceResource').addEventListener('change', () => {
        const node = state.workflow.nodes.find(item => item.id === state.selectedNodeId);
        if (!node || node.type !== 'source') return;
        node.config.resourceId = byId('sourceResource').value;
        const resource = state.resources.find(item => item.id === node.config.resourceId);
        if (resource && (!node.name || node.name === labels.source)) node.name = resource.table;
        byId('nodeConfig').value = JSON.stringify(node.config, null, 2);
        byId('nodeName').value = node.name;
        markDirty();
        renderNodes();
    });
    byId('destinationConnection').addEventListener('change', () => {
        const node = state.workflow.nodes.find(item => item.id === state.selectedNodeId);
        if (!node || node.type !== 'destination') return;
        node.config.connectionKey = byId('destinationConnection').value;
        const connection = state.connections.find(item => item.connectionKey === node.config.connectionKey);
        if (connection && !node.config.schema) node.config.schema = connection.provider === 'mssql' ? 'dbo' : connection.provider === 'postgres' ? 'public' : '';
        byId('nodeConfig').value = JSON.stringify(node.config, null, 2);
        markDirty();
        renderNodes();
    });
    byId('removeNodeBtn').addEventListener('click', () => {
        const id = state.selectedNodeId;
        if (!id) return;
        state.workflow.nodes = state.workflow.nodes.filter(node => node.id !== id);
        state.workflow.edges = state.workflow.edges.filter(edge => edge.sourceNodeId !== id && edge.targetNodeId !== id);
        state.selectedNodeId = null;
        markDirty();
        render();
    });
    byId('saveBtn').addEventListener('click', save);
    byId('validateBtn').addEventListener('click', () => {
        if (applySelectedConfig()) vscode.postMessage({ command: 'validate', workflow: clone(state.workflow) });
    });
    byId('jsonBtn').addEventListener('click', () => vscode.postMessage({ command: 'openJson' }));
    byId('runBtn').addEventListener('click', () => {
        if (applySelectedConfig()) vscode.postMessage({ command: 'run', workflow: clone(state.workflow) });
    });
    window.addEventListener('message', event => {
        const message = event.data;
        if (message.command === 'init') {
            state.workflow = message.workflow;
            state.resources = message.resources || [];
            state.connections = message.connections || [];
            byId('workflowTitle').textContent = state.workflow.name;
            byId('workflowMeta').textContent = state.workflow.nodes.length + ' nodes · ' + state.workflow.edges.length + ' edges';
            renderResources();
            render();
            clearDirty();
        } else if (message.command === 'saved') {
            clearDirty();
            byId('workflowMeta').textContent = state.workflow.nodes.length + ' nodes · ' + state.workflow.edges.length + ' edges · Saved';
        } else if (message.command === 'validation') {
            const panel = byId('validationPanel');
            panel.replaceChildren();
            panel.classList.remove('hidden');
            if (!message.issues.length) {
                const ok = document.createElement('div');
                ok.className = 'validation-ok';
                ok.textContent = '✓ Workflow hợp lệ về cấu trúc và resource tham chiếu.';
                panel.append(ok);
            } else {
                message.issues.forEach(issue => {
                    const item = document.createElement('div');
                    item.className = 'validation-item';
                    item.textContent = '⚠ ' + issue.message + (issue.nodeId ? ' · ' + issue.nodeId : '');
                    panel.append(item);
                });
            }
        } else if (message.command === 'runResult') {
            byId('workflowMeta').textContent = 'Run ' + message.result.status + ' · ' + message.result.rowsRead + ' rows read · ' + message.result.rowsWritten + ' rows written';
        } else if (message.command === 'error') {
            byId('workflowMeta').textContent = 'Lỗi: ' + message.message;
        }
    });
    vscode.postMessage({ command: 'ready' });
}());
