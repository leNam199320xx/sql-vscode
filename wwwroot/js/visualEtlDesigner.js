(function () {
    const vscode = acquireVsCodeApi();
    const byId = (id) => document.getElementById(id);
    const state = {
        workflow: null, resources: [], connections: [], selectedNodeId: null, selectedNodeIds: [],
        selectedEdgeId: null, connectMode: false, connectFrom: null, dirty: false, metadataByNode: {}, metadataPending: {},
        zoom: 1, pan: null, suppressCanvasClick: false, suppressNodeClick: false,
        groupDrag: null, boxSelect: null, snapToGrid: true, gridSize: 20,
        historyPast: [], historyFuture: [], historyCurrent: null, historyLimit: 100
    };
    const labels = {
        source: 'Physical Source', transform: 'Transform', join: 'Join',
        derivedSource: 'Derived Source', destination: 'Destination', subworkflowInput: 'Subworkflow Input', subworkflowOutput: 'Subworkflow Output'
    };
    const symbols = { source: 'S', transform: 'T', join: 'J', derivedSource: 'D', destination: 'O', subworkflowInput: 'I', subworkflowOutput: 'O' };

    function makeId() {
        return window.crypto && window.crypto.randomUUID
            ? window.crypto.randomUUID()
            : 'node-' + Date.now() + '-' + Math.random().toString(16).slice(2);
    }
    function clone(value) { return JSON.parse(JSON.stringify(value)); }
    function updateHistoryButtons() {
        byId('undoBtn').disabled = state.historyPast.length === 0;
        byId('redoBtn').disabled = state.historyFuture.length === 0;
    }
    function markDirty() {
        const snapshot = JSON.stringify(state.workflow);
        if (state.historyCurrent !== null && snapshot !== state.historyCurrent) {
            state.historyPast.push(state.historyCurrent);
            if (state.historyPast.length > state.historyLimit) state.historyPast.shift();
            state.historyFuture = [];
        }
        state.historyCurrent = snapshot;
        updateHistoryButtons();
        state.dirty = true;
        byId('saveState').textContent = 'Có thay đổi chưa lưu';
        byId('saveState').classList.add('dirty');
    }
    function undo() {
        const snapshot = state.historyPast.pop();
        if (!snapshot) return;
        const current = JSON.stringify(state.workflow);
        state.workflow = JSON.parse(snapshot);
        state.historyFuture.push(current);
        state.historyCurrent = JSON.stringify(state.workflow);
        state.selectedNodeIds = state.selectedNodeIds.filter(id => state.workflow.nodes.some(node => node.id === id));
        state.selectedNodeIds = state.selectedNodeIds.filter(id => state.workflow.nodes.some(node => node.id === id));
        state.selectedNodeId = state.workflow.nodes.some(node => node.id === state.selectedNodeId) ? state.selectedNodeId : null;
        state.selectedEdgeId = state.workflow.edges.some(edge => edge.id === state.selectedEdgeId) ? state.selectedEdgeId : null;
        state.connectMode = false;
        state.connectFrom = null;
        byId('connectBtn').classList.remove('connecting');
        state.dirty = true;
        byId('saveState').textContent = 'Có thay đổi chưa lưu';
        byId('saveState').classList.add('dirty');
        updateHistoryButtons();
        render();
    }
    function redo() {
        const snapshot = state.historyFuture.pop();
        if (!snapshot) return;
        const current = JSON.stringify(state.workflow);
        state.workflow = JSON.parse(snapshot);
        state.historyPast.push(current);
        state.historyCurrent = JSON.stringify(state.workflow);
        state.selectedNodeId = state.workflow.nodes.some(node => node.id === state.selectedNodeId) ? state.selectedNodeId : null;
        state.selectedEdgeId = state.workflow.edges.some(edge => edge.id === state.selectedEdgeId) ? state.selectedEdgeId : null;
        state.connectMode = false;
        state.connectFrom = null;
        byId('connectBtn').classList.remove('connecting');
        state.dirty = true;
        byId('saveState').textContent = 'Có thay đổi chưa lưu';
        state.dirty = true;
        byId('saveState').classList.add('dirty');
        updateHistoryButtons();
        render();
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
        if (type === 'subworkflowInput' || type === 'subworkflowOutput') return { portId: type === 'subworkflowInput' ? 'input-1' : 'output-1' };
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
        if (node.type === 'subworkflowInput' || node.type === 'subworkflowOutput') return 'Port: ' + (config.portId || 'Chưa gán port');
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
    function ensureWorkflowGroups() {
        if (!Array.isArray(state.workflow.groups)) state.workflow.groups = [];
        return state.workflow.groups;
    }
    function groupForNode(node) {
        return ensureWorkflowGroups().find(group => group.id === node.groupId) || null;
    }
    function groupNodes(groupId) {
        return state.workflow.nodes.filter(node => node.groupId === groupId);
    }
    function groupBounds(nodes) {
        const entries = nodes.map(node => ({ node, size: { width: 228, height: 110 } }));
        return {
            left: Math.min(...entries.map(item => item.node.position?.x || 0)) - 22,
            top: Math.min(...entries.map(item => item.node.position?.y || 0)) - 34,
            right: Math.max(...entries.map(item => (item.node.position?.x || 0) + item.size.width)) + 22,
            bottom: Math.max(...entries.map(item => (item.node.position?.y || 0) + item.size.height)) + 22
        };
    }
    function collapsedGroupPosition(group) {
        const nodes = groupNodes(group.id);
        if (!nodes.length) return { x: 20, y: 20 };
        return { x: Math.max(20, Math.min(...nodes.map(node => node.position?.x || 0)) - 10),
            y: Math.max(20, Math.min(...nodes.map(node => node.position?.y || 0)) - 10) };
    }
    function renderGroupFrames(layer) {
        const groups = ensureWorkflowGroups();
        groups.forEach(group => {
            const nodes = groupNodes(group.id);
            if (!nodes.length) return;
            if (group.collapsed) {
                const position = collapsedGroupPosition(group);
                const proxy = document.createElement('div');
                proxy.className = 'node-group-proxy';
                proxy.style.left = position.x + 'px';
                proxy.style.top = position.y + 'px';
                const title = document.createElement('strong'); title.textContent = group.name;
                const count = document.createElement('small'); count.textContent = nodes.length + ' nodes';
                const toggle = document.createElement('button'); toggle.type = 'button'; toggle.textContent = 'Expand';
                toggle.addEventListener('pointerdown', event => event.stopPropagation());
                toggle.addEventListener('click', event => { event.stopPropagation(); group.collapsed = false; markDirty(); render(); });
                proxy.append(title, count, toggle);
                proxy.addEventListener('pointerdown', event => {
                    state.selectedNodeIds = nodes.map(node => node.id);
                    state.selectedNodeId = nodes[0].id;
                    startGroupDrag(event, nodes[0].id);
                });
                proxy.addEventListener('click', event => { event.stopPropagation(); state.selectedNodeIds = nodes.map(node => node.id); state.selectedNodeId = nodes[0].id; render(); });
                layer.append(proxy);
            } else {
                const bounds = groupBounds(nodes);
                const frame = document.createElement('div');
                frame.className = 'node-group-frame';
                frame.style.left = bounds.left + 'px'; frame.style.top = bounds.top + 'px';
                frame.style.width = (bounds.right - bounds.left) + 'px'; frame.style.height = (bounds.bottom - bounds.top) + 'px';
                const title = document.createElement('span'); title.className = 'node-group-title'; title.textContent = group.name;
                frame.append(title); layer.append(frame);
            }
        });
    }
    function renderNodes() {
        const layer = byId('nodeLayer');
        layer.replaceChildren();
        renderGroupFrames(layer);
        state.workflow.nodes.forEach(node => {
            const group = groupForNode(node);
            if (group?.collapsed) return;
            const card = document.createElement('article');
            card.className = 'node-card' + (state.selectedNodeIds.includes(node.id) || node.id === state.selectedNodeId ? ' selected' : '') +
                (state.connectFrom === node.id ? ' connect-source' : '');
            card.style.left = (node.position && node.position.x || 80) + 'px';
            card.style.top = (node.position && node.position.y || 80) + 'px';
            card.draggable = false;
            card.dataset.nodeId = node.id;
            card.addEventListener('pointerdown', event => startGroupDrag(event, node.id));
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
                if (state.suppressNodeClick) { state.suppressNodeClick = false; return; }
                if (state.connectMode) { handleConnectClick(node.id); return; }
                if (event.ctrlKey || event.metaKey) {
                    const selected = new Set(state.selectedNodeIds);
                    if (selected.has(node.id)) selected.delete(node.id); else selected.add(node.id);
                    state.selectedNodeIds = Array.from(selected);
                    state.selectedNodeId = selected.has(node.id) ? node.id : (state.selectedNodeIds[state.selectedNodeIds.length - 1] || null);
                } else {
                    state.selectedNodeIds = [node.id];
                    state.selectedNodeId = node.id;
                }
                state.selectedEdgeId = null;
                render();
            });
            layer.append(card);
        });
        const canvas = byId('canvas');
        const maxX = Math.max(0, ...state.workflow.nodes.map(node => (node.position?.x || 0) + 300));
        const maxY = Math.max(0, ...state.workflow.nodes.map(node => (node.position?.y || 0) + 150));
        canvas.style.width = Math.max(1800, maxX + 80) + 'px';
        canvas.style.height = Math.max(1200, maxY + 80) + 'px';
        byId('emptyCanvas').classList.toggle('hidden', state.workflow.nodes.length > 0);
        byId('nodeCount').textContent = state.workflow.nodes.length + ' nodes · ' + state.workflow.edges.length + ' edges · ' + ensureWorkflowGroups().length + ' groups';
        renderEdges();
    }
    function snapValue(value) { return state.snapToGrid ? Math.round(value / state.gridSize) * state.gridSize : value; }
    function startGroupDrag(event, nodeId) {
        state.suppressNodeClick = false;
        if (event.button !== 0 || state.connectMode || event.target.closest('.node-port')) return;
        const draggedNode = state.workflow.nodes.find(item => item.id === nodeId);
        const group = draggedNode ? groupForNode(draggedNode) : null;
        if (!group && !state.selectedNodeIds.includes(nodeId)) return;
        const movingIds = group ? groupNodes(group.id).map(node => node.id) :
            (state.selectedNodeIds.includes(nodeId) ? state.selectedNodeIds : [nodeId]);
        if (!state.selectedNodeIds.includes(nodeId)) {
            state.selectedNodeIds = movingIds;
            state.selectedNodeId = nodeId;
        }
        const positions = new Map(movingIds.map(id => {
            const node = state.workflow.nodes.find(item => item.id === id);
            return [id, { x: node.position?.x || 0, y: node.position?.y || 0 }];
        }));
        state.groupDrag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, positions, moved: false };
        event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault();
    }
    function getSmartSnapDelta(rawDx, rawDy, positions) {
        const movingIds = new Set(positions.keys());
        const moving = state.workflow.nodes.filter(node => movingIds.has(node.id));
        const stationary = state.workflow.nodes.filter(node => !movingIds.has(node.id));
        const tolerance = 8;
        let bestX = null, bestY = null;
        moving.forEach(node => {
            const size = nodeSize(node), original = positions.get(node.id);
            const xs = [original.x + rawDx, original.x + rawDx + size.width / 2, original.x + rawDx + size.width];
            const ys = [original.y + rawDy, original.y + rawDy + size.height / 2, original.y + rawDy + size.height];
            stationary.forEach(other => {
                const otherSize = nodeSize(other), ox = other.position?.x || 0, oy = other.position?.y || 0;
                [ox, ox + otherSize.width / 2, ox + otherSize.width].forEach(target => xs.forEach(candidate => {
                    const delta = target - candidate;
                    if (Math.abs(delta) <= tolerance && (!bestX || Math.abs(delta) < Math.abs(bestX.delta))) bestX = { delta, value: target };
                }));
                [oy, oy + otherSize.height / 2, oy + otherSize.height].forEach(target => ys.forEach(candidate => {
                    const delta = target - candidate;
                    if (Math.abs(delta) <= tolerance && (!bestY || Math.abs(delta) < Math.abs(bestY.delta))) bestY = { delta, value: target };
                }));
            });
        });
        return { dx: bestX ? rawDx + bestX.delta : rawDx, dy: bestY ? rawDy + bestY.delta : rawDy,
            guideX: bestX?.value ?? null, guideY: bestY?.value ?? null, snappedX: !!bestX, snappedY: !!bestY };
    }
    function moveGroupDrag(event) {
        const drag=state.groupDrag; if(!drag || drag.pointerId!==event.pointerId)return;
        const rawDx=(event.clientX-drag.startX)/state.zoom, rawDy=(event.clientY-drag.startY)/state.zoom;
        if(Math.abs(rawDx)+Math.abs(rawDy)>2)drag.moved=true; if(!drag.moved)return;
        const snap = getSmartSnapDelta(rawDx, rawDy, drag.positions);
        drag.delta = { dx: snap.dx, dy: snap.dy };
        drag.smartGuides = { x: snap.guideX, y: snap.guideY, snappedX: snap.snappedX, snappedY: snap.snappedY };
        drag.positions.forEach((pos,id)=>{
            const node=state.workflow.nodes.find(item=>item.id===id); if(!node)return;
            node.position={x:Math.max(20,pos.x+snap.dx),y:Math.max(20,pos.y+snap.dy)};
            const card=byId('nodeLayer').querySelector('[data-node-id="'+id+'"]');
            if(card){card.style.left=node.position.x+'px';card.style.top=node.position.y+'px';}
        });
        renderEdges();
        renderAlignmentGuides();
    }
    function endGroupDrag(event) {
        const drag=state.groupDrag; if(!drag || drag.pointerId!==event.pointerId)return;
        state.groupDrag=null;
        const guides = byId('alignmentGuides'); if (guides) guides.replaceChildren();
        if(!drag.moved)return;
        const anchorId=drag.positions.keys().next().value;
        const anchor=drag.positions.get(anchorId);
        const rawDx=(event.clientX-drag.startX)/state.zoom, rawDy=(event.clientY-drag.startY)/state.zoom;
        const smart = drag.delta || getSmartSnapDelta(rawDx, rawDy, drag.positions);
        const dx = smart.snappedX || !state.snapToGrid ? smart.dx : snapValue(anchor.x + smart.dx) - anchor.x;
        const dy = smart.snappedY || !state.snapToGrid ? smart.dy : snapValue(anchor.y + smart.dy) - anchor.y;
        state.workflow.nodes.forEach(node=>{const original=drag.positions.get(node.id);if(original)node.position={x:Math.max(20,original.x+dx),y:Math.max(20,original.y+dy)};});
        state.suppressNodeClick=true; markDirty(); renderNodes();
    }
    function beginBoxSelect(event) {
        const canvas=byId('canvas'); let box=byId('selectionBox');
        if(!box){box=document.createElement('div');box.id='selectionBox';box.className='selection-box';canvas.append(box);}
        const point=canvasPoint(event);
        state.boxSelect={pointerId:event.pointerId,start:point,additive:event.ctrlKey||event.metaKey};
        if(!state.boxSelect.additive)state.selectedNodeIds=[];
        box.style.left=point.x+'px';box.style.top=point.y+'px';box.style.width='0px';box.style.height='0px';box.classList.remove('hidden');
        byId('canvasViewport').setPointerCapture(event.pointerId);event.preventDefault();
    }
    function updateBoxSelect(event) {
        const selection=state.boxSelect;if(!selection||selection.pointerId!==event.pointerId)return;
        const point=canvasPoint(event), left=Math.min(selection.start.x,point.x),top=Math.min(selection.start.y,point.y);
        const width=Math.abs(point.x-selection.start.x),height=Math.abs(point.y-selection.start.y);
        const box=byId('selectionBox');box.style.left=left+'px';box.style.top=top+'px';box.style.width=width+'px';box.style.height=height+'px';
        const selected=new Set(selection.additive?state.selectedNodeIds:[]);
        state.workflow.nodes.forEach(node=>{const x=node.position?.x||0,y=node.position?.y||0;if(x+228>=left&&x<=left+width&&y+110>=top&&y<=top+height)selected.add(node.id);});
        state.selectedNodeIds=Array.from(selected);state.selectedNodeId=state.selectedNodeIds[state.selectedNodeIds.length-1]||null;
        byId('nodeLayer').querySelectorAll('.node-card').forEach(card=>card.classList.toggle('selected',selected.has(card.dataset.nodeId)));
    }
    function endBoxSelect(event) {
        if(!state.boxSelect||state.boxSelect.pointerId!==event.pointerId)return;
        state.boxSelect=null;const box=byId('selectionBox');if(box)box.classList.add('hidden');
        state.suppressCanvasClick=true;renderProperties();renderEdges();
    }
    function renderEdges() {
        const svg = byId('edgeLayer');
        svg.replaceChildren();
        state.workflow.edges.forEach(edge => {
            const source = state.workflow.nodes.find(node => node.id === edge.sourceNodeId);
            const target = state.workflow.nodes.find(node => node.id === edge.targetNodeId);
            if (!source || !target) return;
            const sourceGroup = groupForNode(source), targetGroup = groupForNode(target);
            const sourceCollapsed = sourceGroup?.collapsed ? collapsedGroupPosition(sourceGroup) : null;
            const targetCollapsed = targetGroup?.collapsed ? collapsedGroupPosition(targetGroup) : null;
            if (sourceCollapsed && targetCollapsed && sourceGroup.id === targetGroup.id) return;
            const sx = sourceCollapsed ? sourceCollapsed.x + 250 : (source.position.x || 0) + 228;
            const sy = sourceCollapsed ? sourceCollapsed.y + 35 : (source.position.y || 0) + 47;
            const tx = targetCollapsed ? targetCollapsed.x : target.position.x || 0;
            const ty = targetCollapsed ? targetCollapsed.y + 35 : (target.position.y || 0) + 47;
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

    function syncConfigEditor(node) {
        byId('nodeConfig').value = JSON.stringify(node.config || {}, null, 2);
        markDirty();
        renderNodes();
    }
    function makeField(labelText, control) {
        const wrap = document.createElement('div');
        wrap.className = 'field';
        const label = document.createElement('label');
        label.textContent = labelText;
        wrap.append(label, control);
        return wrap;
    }
    function makeInput(value, type, onChange) {
        const el = document.createElement('input');
        el.className = 'input';
        el.type = type || 'text';
        el.value = value === undefined || value === null ? '' : String(value);
        el.addEventListener('change', () => onChange(type === 'number' ? (el.value === '' ? undefined : Number(el.value)) : el.value));
        return el;
    }
    function makeSelect(value, choices, onChange) {
        const el = document.createElement('select');
        el.className = 'input';
        choices.forEach(([key, title]) => {
            const option = document.createElement('option');
            option.value = key;
            option.textContent = title;
            el.append(option);
        });
        if (!choices.length) choices.push(['', 'Không có lựa chọn']);
        el.value = value || choices[0][0];
        el.addEventListener('change', () => onChange(el.value));
        return el;
    }
    function makeTextarea(value, placeholder, onChange) {
        const el = document.createElement('textarea');
        el.className = 'input structured-textarea';
        el.value = value || '';
        el.placeholder = placeholder || '';
        el.addEventListener('change', () => onChange(el.value));
        return el;
    }
    function commitStructured(node) {
        byId('nodeConfig').value = JSON.stringify(node.config || {}, null, 2);
        markDirty();
        renderNodes();
    }

    function nodeColumns(nodeId, visited = new Set()) {
        if (visited.has(nodeId)) return [];
        visited.add(nodeId);
        const node=state.workflow.nodes.find(item=>item.id===nodeId);
        if(!node)return [];
        const live=(state.metadataByNode[nodeId]?.columns||[]).map(column=>column.name);
        if(live.length)return live;
        const parents=upstreamNodes(node);
        const parentColumns=parents.map(parent=>nodeColumns(parent.id,new Set(visited)));
        if(node.type==='derivedSource')return parentColumns[0]||[];
        if(node.type==='transform'){
            if(node.config.operation==='select')return node.config.columns||[];
            if(node.config.operation==='derive')return [...(parentColumns[0]||[]),...(node.config.derivedColumns||[]).map(item=>item.outputColumn)];
            if(node.config.operation==='aggregate')return [...(node.config.groupBy||[]),...(node.config.aggregates||[]).map(item=>item.outputColumn)];
            return parentColumns[0]||[];
        }
        if(node.type==='join')return [...(parentColumns[0]||[]).map(name=>'left.'+name),...(parentColumns[1]||[]).map(name=>'right.'+name)];
        return [];
    }
    function metadataIdentity(node) {
        if(node.type==='source')return node.id+':source:'+String(node.config.resourceId||'');
        return node.id+':destination:'+String(node.config.connectionKey||'')+':'+String(node.config.schema||'')+':'+String(node.config.table||'');
    }
    function requestNodeMetadata(node) {
        if (!node || !['source','destination'].includes(node.type)) return;
        if(node.type==='destination' && (!node.config.connectionKey || !node.config.table))return;
        const key = metadataIdentity(node);
        if (state.metadataByNode[node.id]?.requestKey === key || state.metadataPending[node.id] === key) return;
        state.metadataPending[node.id] = key;
        vscode.postMessage({ command: 'getMetadata', nodeId: node.id, requestKey: key, workflow: clone(state.workflow) });
    }
    function upstreamNodes(node) {
        return state.workflow.edges.filter(edge => edge.targetNodeId === node.id)
            .map(edge => state.workflow.nodes.find(item => item.id === edge.sourceNodeId)).filter(Boolean);
    }
    function requestAncestorMetadata(node, visited = new Set()) {
        if(!node || visited.has(node.id))return;
        visited.add(node.id);
        upstreamNodes(node).forEach(parent=>{
            if(parent.type==='source'||parent.type==='destination')requestNodeMetadata(parent);
            requestAncestorMetadata(parent,visited);
        });
    }
    function isDownstreamOf(node, ancestorId, visited = new Set()) {
        if(!node || visited.has(node.id))return false;
        visited.add(node.id);
        return upstreamNodes(node).some(parent=>parent.id===ancestorId||isDownstreamOf(parent,ancestorId,visited));
    }
    function columnSelect(value, columns, placeholder, onChange) {
        const choices = [['', placeholder || 'Chọn cột'], ...columns.map(name => [name, name])];
        return makeSelect(value, choices, onChange);
    }
    function addMappingEditor(host, node, sourceColumns, targetColumns) {
        const config = node.config;
        if (!Array.isArray(config.columnMappings)) config.columnMappings = [];
        const rows = document.createElement('div'); rows.className = 'repeat-list';
        const renderRows = () => {
            rows.replaceChildren();
            config.columnMappings.forEach((mapping,index) => {
                const row = document.createElement('div'); row.className='repeat-card';
                const source = sourceColumns.length
                    ? columnSelect(mapping.sourceColumn, sourceColumns, 'Cột nguồn', value=>{mapping.sourceColumn=value;commitStructured(node);})
                    : makeInput(mapping.sourceColumn || '', 'text', value=>{mapping.sourceColumn=value;commitStructured(node);});
                const target = targetColumns.length
                    ? columnSelect(mapping.targetColumn, targetColumns, 'Cột đích', value=>{mapping.targetColumn=value;commitStructured(node);})
                    : makeInput(mapping.targetColumn || '', 'text', value=>{mapping.targetColumn=value;commitStructured(node);});
                const remove=document.createElement('button');remove.className='button danger';remove.textContent='Xóa';
                remove.addEventListener('click',()=>{config.columnMappings.splice(index,1);commitStructured(node);renderRows();});
                row.append(source,target,remove);rows.append(row);
            });
        };
        renderRows();
        const add=document.createElement('button');add.className='button secondary';add.textContent='+ Thêm ánh xạ';
        add.addEventListener('click',()=>{
            const used=new Set(config.columnMappings.map(item=>item.sourceColumn));
            const source=sourceColumns.find(item=>!used.has(item)) || '';
            const target=targetColumns.includes(source)?source:'';
            config.columnMappings.push({sourceColumn:source,targetColumn:target});
            commitStructured(node);renderRows();
        });
        host.append(rows,add);
    }

    function renderFilterEditor(host, node, configKey) {
        const config = node.config;
        if (!Array.isArray(config[configKey])) config[configKey] = [];
        const heading = document.createElement('div');
        heading.className = 'subsection-title';
        heading.textContent = 'Điều kiện lọc';
        host.append(heading);
        host.append(makeField('Ghép điều kiện', makeSelect(config.filterLogic || 'and', [['and','AND – tất cả đúng'],['or','OR – một điều kiện đúng']], value => {
            config.filterLogic = value; commitStructured(node);
        })));
        const rows = document.createElement('div');
        rows.className = 'repeat-list';
        const renderRows = () => {
            rows.replaceChildren();
            config[configKey].forEach((filter, index) => {
                const row = document.createElement('div');
                row.className = 'repeat-card';
                const availableColumns = node.type === 'source' ? nodeColumns(node.id) : upstreamNodes(node).flatMap(parent => nodeColumns(parent.id));
                const column = availableColumns.length ? columnSelect(filter.column, availableColumns, 'Chọn cột', value => { filter.column = value; commitStructured(node); }) : makeInput(filter.column, 'text', value => { filter.column = value; commitStructured(node); });
                column.placeholder = 'Tên cột';
                const operator = makeSelect(filter.operator || 'eq', [
                    ['eq','='],['neq','<>'],['gt','>'],['gte','>='],['lt','<'],['lte','<='],
                    ['contains','Contains'],['startsWith','Starts with'],['endsWith','Ends with'],
                    ['isNull','IS NULL'],['isNotNull','IS NOT NULL'],['in','IN'],['notIn','NOT IN'],['between','BETWEEN']
                ], value => { filter.operator = value; commitStructured(node); renderRows(); });
                const value = makeInput(filter.value, 'text', next => { filter.value = next; commitStructured(node); });
                value.placeholder = 'Giá trị';
                row.append(column, operator);
                if (!['isNull','isNotNull'].includes(filter.operator)) row.append(value);
                if (filter.operator === 'between') {
                    const second = makeInput(filter.secondValue, 'text', next => { filter.secondValue = next; commitStructured(node); });
                    second.placeholder = 'Giá trị đến';
                    row.append(second);
                }
                if (filter.operator === 'in' || filter.operator === 'notIn') {
                    const values = makeInput((filter.values || []).join(','), 'text', next => { filter.values = next.split(',').map(v => v.trim()).filter(Boolean); commitStructured(node); });
                    values.placeholder = 'Danh sách, phân cách dấu phẩy';
                    row.append(values);
                }
                const remove = document.createElement('button');
                remove.className = 'button danger';
                remove.type = 'button';
                remove.textContent = 'Xóa';
                remove.addEventListener('click', () => { config[configKey].splice(index,1); commitStructured(node); renderRows(); });
                row.append(remove);
                rows.append(row);
            });
        };
        renderRows();
        const add = document.createElement('button');
        add.className = 'button secondary';
        add.type = 'button';
        add.textContent = '+ Thêm điều kiện';
        add.addEventListener('click', () => {
            config[configKey].push({ id: makeId(), column: '', operator: 'eq', value: '' });
            commitStructured(node); renderRows();
        });
        host.append(rows, add);
    }
    function renderStructuredConfig(node) {
        const host = byId('structuredConfig');
        host.replaceChildren();
        const config = node.config || (node.config = {});
        const addTextList = (label, key, hint) => {
            host.append(makeField(label, makeTextarea((config[key] || []).join('\n'), hint, value => {
                config[key] = value.split(/\r?\n/).map(item => item.trim()).filter(Boolean);
                commitStructured(node);
            })));
        };
        const addNumber = (label, key, fallback, min, max) => {
            const el = makeInput(config[key] ?? fallback, 'number', value => {
                if (value !== undefined) config[key] = Math.max(min, Math.min(max, value));
                commitStructured(node);
            });
            el.min = String(min); el.max = String(max);
            host.append(makeField(label, el));
        };
        if (node.type === 'source') {
            host.append(makeField('Table Resource', makeSelect(config.resourceId, state.resources.map(item => [item.id, item.connectionName + ' / ' + item.table]), value => {
                config.resourceId = value; state.metadataByNode[node.id]=null; commitStructured(node); requestNodeMetadata(node);
            })));
            const sourceCols = nodeColumns(node.id);
            if (sourceCols.length) {
                const selected = document.createElement('select'); selected.className='input'; selected.multiple=true; selected.size=Math.min(7,Math.max(3,sourceCols.length));
                sourceCols.forEach(name=>{const option=document.createElement('option');option.value=name;option.textContent=name;option.selected=(config.selectedColumns||[]).includes(name);selected.append(option);});
                selected.addEventListener('change',()=>{config.selectedColumns=Array.from(selected.selectedOptions).map(option=>option.value);commitStructured(node);});
                host.append(makeField('Cột cần đọc (để trống = tất cả)',selected));
            } else addTextList('Cột cần đọc (để trống = tất cả)', 'selectedColumns', 'Metadata chưa tải; nhập mỗi dòng một tên cột');
            renderFilterEditor(host, node, 'filters');
            addNumber('Giới hạn số dòng (0 = không giới hạn)', 'rowLimit', 0, 0, 100000000);
            addNumber('Batch size', 'batchSize', 10000, 1, 100000);
            host.append(makeField('Partition strategy', makeSelect(config.partition?.strategy || 'auto', [
                ['auto','Auto'],['sequential','Sequential'],['keyset','Keyset (chưa hỗ trợ)'],['range','Range (chưa hỗ trợ)'],['hash','Hash (chưa hỗ trợ)']
            ], value => { config.partition = { ...(config.partition || {}), strategy: value }; commitStructured(node); })));
            addTextList('Order By (mỗi dòng: column ASC hoặc column DESC)', 'orderByText', 'Ví dụ: CreatedAt DESC');
            if (config.orderBy && !config.orderByText) config.orderByText = config.orderBy.map(x => x.column + ' ' + x.direction.toUpperCase()).join('\n');
            const orderField = host.lastElementChild;
            const orderArea = orderField && orderField.querySelector('textarea');
            if (orderArea) {
                orderArea.value = config.orderByText || '';
                orderArea.addEventListener('change', () => {
                    config.orderBy = orderArea.value.split(/\r?\n/).map(line => {
                        const parts = line.trim().split(/\s+/); return parts[0] ? { column: parts[0], direction: (parts[1] || 'asc').toLowerCase() === 'desc' ? 'desc' : 'asc' } : null;
                    }).filter(Boolean);
                    commitStructured(node);
                });
            }
        } else if (node.type === 'transform') {
            host.append(makeField('Operation', makeSelect(config.operation || 'filter', [
                ['select','Select columns'],['filter','Filter rows'],['derive','Derived columns'],
                ['aggregate','Aggregate / Group By'],['sort','Sort'],['customSql','Custom SQL (engine validation applies)']
            ], value => { config.operation = value; commitStructured(node); renderStructuredConfig(node); })));
            if (config.operation === 'select') addTextList('Columns', 'columns', 'Mỗi dòng một tên cột');
            if (config.operation === 'filter') renderFilterEditor(host, node, 'filters');
            if (config.operation === 'derive') {
                const area = makeTextarea(JSON.stringify(config.derivedColumns || [], null, 2), '[{"outputColumn":"Total","expression":"Price * Qty"}]', value => {
                    try { config.derivedColumns = JSON.parse(value || '[]'); commitStructured(node); } catch (error) { showStructuredError(host, error.message); }
                });
                host.append(makeField('Derived columns (JSON)', area));
            }
            if (config.operation === 'aggregate') {
                addTextList('Group By columns', 'groupBy', 'Mỗi dòng một cột');
                const area = makeTextarea(JSON.stringify(config.aggregates || [], null, 2), '[{"column":"Amount","operation":"sum","outputColumn":"Total"}]', value => {
                    try { config.aggregates = JSON.parse(value || '[]'); commitStructured(node); } catch (error) { showStructuredError(host, error.message); }
                });
                host.append(makeField('Aggregates (JSON)', area));
            }
            if (config.operation === 'sort') {
                const area = makeTextarea(JSON.stringify(config.sortBy || [], null, 2), '[{"column":"CreatedAt","direction":"desc"}]', value => {
                    try { config.sortBy = JSON.parse(value || '[]'); commitStructured(node); } catch (error) { showStructuredError(host, error.message); }
                });
                host.append(makeField('Sort columns (JSON)', area));
            }
            if (config.operation === 'customSql') {
                host.append(makeField('Expression', makeTextarea(config.expression || '', 'SQL expression', value => { config.expression = value; commitStructured(node); })));
            }
        } else if (node.type === 'join') {
            host.append(makeField('Join type', makeSelect(config.joinType || 'inner', [['inner','Inner'],['left','Left'],['right','Right'],['full','Full']], value => { config.joinType = value; commitStructured(node); })));
            const parents=upstreamNodes(node);
            parents.slice(0,2).forEach(parent=>requestNodeMetadata(parent));
            const leftColumns=parents[0]?nodeColumns(parents[0].id):[];
            const rightColumns=parents[1]?nodeColumns(parents[1].id):[];
            const heading=document.createElement('div');heading.className='subsection-title';heading.textContent='Cặp khóa Join';host.append(heading);
            if(parents.length<2){const note=document.createElement('div');note.className='field-hint';note.textContent='Nối ít nhất hai node đầu vào để chọn cột theo metadata.';host.append(note);}
            const rows=document.createElement('div');rows.className='repeat-list';
            const renderKeys=()=>{
                rows.replaceChildren();
                (config.keys||[]).forEach((key,index)=>{
                    const row=document.createElement('div');row.className='repeat-card';
                    const left=leftColumns.length?columnSelect(key.leftColumn,leftColumns,parents[0]?.name||'Cột trái',value=>{key.leftColumn=value;commitStructured(node);}):makeInput(key.leftColumn||'','text',value=>{key.leftColumn=value;commitStructured(node);});
                    const right=rightColumns.length?columnSelect(key.rightColumn,rightColumns,parents[1]?.name||'Cột phải',value=>{key.rightColumn=value;commitStructured(node);}):makeInput(key.rightColumn||'','text',value=>{key.rightColumn=value;commitStructured(node);});
                    const remove=document.createElement('button');remove.className='button danger';remove.textContent='Xóa';
                    remove.addEventListener('click',()=>{config.keys.splice(index,1);commitStructured(node);renderKeys();});
                    row.append(left,right,remove);rows.append(row);
                });
            };
            renderKeys();
            const add=document.createElement('button');add.className='button secondary';add.textContent='+ Thêm cặp khóa';
            add.addEventListener('click',()=>{config.keys=config.keys||[];config.keys.push({leftColumn:leftColumns[0]||'',rightColumn:rightColumns[0]||''});commitStructured(node);renderKeys();});
            host.append(rows,add);
        } else if (node.type === 'derivedSource') {
            host.append(makeField('Materialization', makeSelect(config.materialization || 'auto', [['auto','Auto'],['memory','Memory'],['disk','Disk']], value => { config.materialization=value; commitStructured(node); })));
            const reuse = document.createElement('input'); reuse.type='checkbox'; reuse.checked=config.reuse !== false;
            reuse.addEventListener('change',()=>{config.reuse=reuse.checked;commitStructured(node);});
            host.append(makeField('Cho phép tái sử dụng', reuse));
            host.append(makeField('Mô tả', makeInput(config.description || '', 'text', value=>{config.description=value;commitStructured(node);})));
        } else if (node.type === 'destination') {
            host.append(makeField('Connection đích', makeSelect(config.connectionKey, state.connections.map(item=>[item.connectionKey,item.name+' · '+item.provider]), value=>{config.connectionKey=value;state.metadataByNode[node.id]=null;requestNodeMetadata(node);commitStructured(node);renderStructuredConfig(node);})));
            host.append(makeField('Schema', makeInput(config.schema || '', 'text', value=>{config.schema=value;state.metadataByNode[node.id]=null;commitStructured(node);requestNodeMetadata(node);})));
            host.append(makeField('Table', makeInput(config.table || '', 'text', value=>{config.table=value;state.metadataByNode[node.id]=null;commitStructured(node);requestNodeMetadata(node);})));
            host.append(makeField('Write mode', makeSelect(config.writeMode || 'append', [['append','Append'],['replace','Replace (xóa dữ liệu cũ)'],['upsert','Upsert']], value=>{config.writeMode=value;commitStructured(node);renderStructuredConfig(node);})));
            addNumber('Batch size', 'batchSize', 500, 1, 10000);
            const destinationMeta=state.metadataByNode[node.id];
            const targetColumns=(destinationMeta?.columns||[]).map(column=>column.name);
            if(config.writeMode==='upsert'){
                const keyChoices=[];
                (destinationMeta?.primaryKeys||[]).forEach(columns=>keyChoices.push({label:'PRIMARY KEY ('+columns.join(', ')+')',columns}));
                (destinationMeta?.uniqueIndexes||[]).forEach(index=>keyChoices.push({label:index.name+' ('+index.columns.join(', ')+')',columns:index.columns}));
                const currentKey=JSON.stringify(config.keyColumns||[]);
                const keys=makeSelect(currentKey,[['','Chọn Primary Key / Unique Index'],...keyChoices.map(item=>[JSON.stringify(item.columns),item.label])],value=>{config.keyColumns=value?JSON.parse(value):[];commitStructured(node);});
                if(keyChoices.some(item=>JSON.stringify(item.columns)===currentKey)) keys.value=currentKey;
                host.append(makeField('Upsert key (chọn đúng một khóa duy nhất)',keys));
                if(!keyChoices.length){const note=document.createElement('div');note.className='field-hint';note.textContent='Không tìm thấy Primary Key hoặc Unique Index hợp lệ trong bảng đích.';host.append(note);}
            }
            const parents=upstreamNodes(node);
            parents.forEach(parent=>requestNodeMetadata(parent));
            const sourceColumns=parents.flatMap(parent=>nodeColumns(parent.id));
            const mappingTitle=document.createElement('div');mappingTitle.className='subsection-title';mappingTitle.textContent='Column mappings';host.append(mappingTitle);
            addMappingEditor(host, node, sourceColumns, targetColumns);
            if(!destinationMeta || !sourceColumns.length){const note=document.createElement('div');note.className='field-hint';note.textContent='Chọn bảng đích và nối node nguồn để tải metadata cột. Khi metadata chưa có, ánh xạ sẽ chưa thể chọn từ danh sách.';host.append(note);}
        }
    }
    function showStructuredError(host, message) {
        let error = host.querySelector('.structured-error');
        if (!error) { error=document.createElement('div'); error.className='structured-error'; host.append(error); }
        error.textContent=message;
    }

    function renderProperties() {
        const node = state.workflow.nodes.find(item => item.id === state.selectedNodeId);
        byId('propertyEmpty').classList.toggle('hidden', Boolean(node));
        byId('propertyEditor').classList.toggle('hidden', !node);
        byId('deleteEdgeBtn').disabled = !state.selectedEdgeId;
        const selectedGroup = node ? groupForNode(node) : null;
        byId('toggleGroupBtn').disabled = !selectedGroup;
        byId('toggleGroupBtn').textContent = selectedGroup?.collapsed ? 'Expand' : 'Collapse';
        byId('ungroupBtn').disabled = !selectedGroup;
        byId('renameGroupBtn').disabled = !selectedGroup;
        if (!node) return;
        byId('nodeName').value = node.name || '';
        byId('nodeConfig').value = JSON.stringify(node.config || {}, null, 2);
        byId('propertyError').classList.add('hidden');
        byId('sourceResourceField').classList.add('hidden');
        byId('destinationConnectionField').classList.add('hidden');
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
        renderStructuredConfig(node);
        if (node.type === 'source' || (node.type === 'destination' && node.config.table)) requestNodeMetadata(node);
        if (node.type === 'join' || node.type === 'destination') requestAncestorMetadata(node);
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
            const previousMetadataKey = ['source','destination'].includes(node.type) ? metadataIdentity(node) : '';
            node.config = config;
            if (['source','destination'].includes(node.type) && metadataIdentity(node) !== previousMetadataKey) {
                state.metadataByNode[node.id] = null;
                requestNodeMetadata(node);
            }
            markDirty();
            byId('propertyError').classList.add('hidden');
            renderNodes();
            renderStructuredConfig(node);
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
        return {
            x: (event.clientX - rect.left + viewport.scrollLeft) / state.zoom,
            y: (event.clientY - rect.top + viewport.scrollTop) / state.zoom
        };
    }
    function setZoom(nextZoom, anchorX, anchorY) {
        const viewport = byId('canvasViewport');
        const next = Math.max(0.35, Math.min(1.8, Math.round(nextZoom * 100) / 100));
        if (next === state.zoom) return;
        const x = anchorX === undefined ? viewport.clientWidth / 2 : anchorX;
        const y = anchorY === undefined ? viewport.clientHeight / 2 : anchorY;
        const worldX = (viewport.scrollLeft + x) / state.zoom;
        const worldY = (viewport.scrollTop + y) / state.zoom;
        state.zoom = next;
        byId('canvas').style.zoom = String(next);
        byId('zoomLabel').textContent = Math.round(next * 100) + '%';
        viewport.scrollLeft = worldX * next - x;
        viewport.scrollTop = worldY * next - y;
    }
    function fitCanvas() {
        const viewport = byId('canvasViewport');
        if (!state.workflow || !state.workflow.nodes.length) {
            setZoom(1, 0, 0);
            viewport.scrollLeft = 0;
            viewport.scrollTop = 0;
            return;
        }
        const nodes = state.workflow.nodes;
        const minX = Math.min(...nodes.map(node => node.position?.x || 0));
        const minY = Math.min(...nodes.map(node => node.position?.y || 0));
        const maxX = Math.max(...nodes.map(node => (node.position?.x || 0) + 250));
        const maxY = Math.max(...nodes.map(node => (node.position?.y || 0) + 130));
        const width = Math.max(300, maxX - minX + 120);
        const height = Math.max(200, maxY - minY + 120);
        const next = Math.max(0.35, Math.min(1.25, Math.min((viewport.clientWidth - 36) / width, (viewport.clientHeight - 36) / height)));
        state.zoom = next;
        byId('canvas').style.zoom = String(next);
        byId('zoomLabel').textContent = Math.round(next * 100) + '%';
        viewport.scrollLeft = Math.max(0, minX * next - 60);
        viewport.scrollTop = Math.max(0, minY * next - 50);
    }
    function autoLayout() {
        if (!state.workflow || !state.workflow.nodes.length) return;
        const nodes = state.workflow.nodes;
        const byNode = new Map(nodes.map(node => [node.id, node]));
        const indegree = new Map(nodes.map(node => [node.id, 0]));
        const outgoing = new Map(nodes.map(node => [node.id, []]));
        state.workflow.edges.forEach(edge => {
            if (!byNode.has(edge.sourceNodeId) || !byNode.has(edge.targetNodeId)) return;
            outgoing.get(edge.sourceNodeId).push(edge.targetNodeId);
            indegree.set(edge.targetNodeId, indegree.get(edge.targetNodeId) + 1);
        });
        const queue = nodes.filter(node => indegree.get(node.id) === 0).map(node => node.id);
        const layer = new Map(nodes.map(node => [node.id, 0]));
        const visited = new Set();
        while (queue.length) {
            const id = queue.shift();
            visited.add(id);
            for (const targetId of outgoing.get(id)) {
                layer.set(targetId, Math.max(layer.get(targetId), layer.get(id) + 1));
                indegree.set(targetId, indegree.get(targetId) - 1);
                if (indegree.get(targetId) === 0) queue.push(targetId);
            }
        }
        const maxLayer = Math.max(0, ...Array.from(layer.values()));
        nodes.filter(node => !visited.has(node.id)).forEach(node => layer.set(node.id, maxLayer + 1));
        const buckets = new Map();
        nodes.forEach(node => {
            const key = layer.get(node.id) || 0;
            if (!buckets.has(key)) buckets.set(key, []);
            buckets.get(key).push(node);
        });
        for (const [column, bucket] of buckets) {
            bucket.forEach((node, index) => {
                node.position = { x: 80 + column * 340, y: 70 + index * 175 };
            });
        }
        markDirty();
        renderNodes();
        fitCanvas();
    }
    function nodeSize(node) {
        const card = byId('nodeLayer').querySelector('[data-node-id="' + node.id + '"]');
        return { width: card ? card.offsetWidth : 228, height: card ? card.offsetHeight : 110 };
    }
    function alignSelectedNodes(action) {
        const selected = state.workflow.nodes.filter(node => state.selectedNodeIds.includes(node.id));
        if (selected.length < 2) return;
        const entries = selected.map(node => {
            const size = nodeSize(node);
            node.position = node.position || { x: 0, y: 0 };
            return { node, x: node.position.x || 0, y: node.position.y || 0, width: size.width, height: size.height };
        });
        const minX = Math.min(...entries.map(item => item.x));
        const maxX = Math.max(...entries.map(item => item.x + item.width));
        const minY = Math.min(...entries.map(item => item.y));
        const maxY = Math.max(...entries.map(item => item.y + item.height));
        const centerX = (minX + maxX) / 2;
        const centerY = (minY + maxY) / 2;
        if (action === 'left') entries.forEach(item => item.node.position.x = minX);
        else if (action === 'right') entries.forEach(item => item.node.position.x = maxX - item.width);
        else if (action === 'top') entries.forEach(item => item.node.position.y = minY);
        else if (action === 'bottom') entries.forEach(item => item.node.position.y = maxY - item.height);
        else if (action === 'center-x') entries.forEach(item => item.node.position.x = centerX - item.width / 2);
        else if (action === 'center-y') entries.forEach(item => item.node.position.y = centerY - item.height / 2);
        else if (action === 'distribute-x' || action === 'distribute-y') {
            const horizontal = action === 'distribute-x';
            const sorted = [...entries].sort((a, b) => horizontal ? a.x - b.x : a.y - b.y);
            const start = horizontal ? sorted[0].x : sorted[0].y;
            const end = horizontal ? sorted[sorted.length - 1].x + sorted[sorted.length - 1].width : sorted[sorted.length - 1].y + sorted[sorted.length - 1].height;
            const total = sorted.reduce((sum, item) => sum + (horizontal ? item.width : item.height), 0);
            const gap = (end - start - total) / (sorted.length - 1);
            let cursor = start;
            sorted.forEach(item => {
                if (horizontal) { item.node.position.x = cursor; cursor += item.width + gap; }
                else { item.node.position.y = cursor; cursor += item.height + gap; }
            });
        }
        markDirty();
        renderNodes();
    }
    function renderAlignmentGuides() {
        const layer = byId('alignmentGuides');
        if (!layer || !state.groupDrag?.moved) return;
        layer.replaceChildren();
        const selected = new Set(state.selectedNodeIds);
        const moving = state.workflow.nodes.filter(node => selected.has(node.id));
        const stationary = state.workflow.nodes.filter(node => !selected.has(node.id));
        const vertical = new Set(), horizontal = new Set(), tolerance = 6;
        const smart = state.groupDrag.smartGuides || {};
        if (smart.x !== null && smart.x !== undefined) vertical.add(Math.round(smart.x));
        if (smart.y !== null && smart.y !== undefined) horizontal.add(Math.round(smart.y));
        moving.forEach(node => {
            const size = nodeSize(node), x = node.position?.x || 0, y = node.position?.y || 0;
            const xs = [x, x + size.width / 2, x + size.width];
            const ys = [y, y + size.height / 2, y + size.height];
            stationary.forEach(other => {
                const otherSize = nodeSize(other), ox = other.position?.x || 0, oy = other.position?.y || 0;
                [ox, ox + otherSize.width / 2, ox + otherSize.width].forEach(value => xs.forEach(candidate => {
                    if (Math.abs(value - candidate) <= tolerance) vertical.add(Math.round(value));
                }));
                [oy, oy + otherSize.height / 2, oy + otherSize.height].forEach(value => ys.forEach(candidate => {
                    if (Math.abs(value - candidate) <= tolerance) horizontal.add(Math.round(value));
                }));
            });
        });
        vertical.forEach(x => {
            const line = document.createElement('div'); line.className = 'alignment-guide vertical';
            line.style.left = x + 'px'; layer.append(line);
        });
        horizontal.forEach(y => {
            const line = document.createElement('div'); line.className = 'alignment-guide horizontal';
            line.style.top = y + 'px'; layer.append(line);
        });
        if (smart.snappedX || smart.snappedY) {
            const label = document.createElement('div'); label.className = 'alignment-guide-label';
            label.textContent = [smart.snappedX ? 'X căn chỉnh' : '', smart.snappedY ? 'Y căn chỉnh' : ''].filter(Boolean).join(' · ');
            label.style.left = Math.max(8, (smart.x || 8) + 6) + 'px';
            label.style.top = Math.max(8, (smart.y || 8) + 6) + 'px';
            layer.append(label);
        }
        const bounds = moving.map(node => {
            const size = nodeSize(node), x = node.position?.x || 0, y = node.position?.y || 0;
            return { left:x, right:x+size.width, top:y, bottom:y+size.height };
        });
        const group = {
            left:Math.min(...bounds.map(b=>b.left)), right:Math.max(...bounds.map(b=>b.right)),
            top:Math.min(...bounds.map(b=>b.top)), bottom:Math.max(...bounds.map(b=>b.bottom))
        };
        let horizontalGap = null, verticalGap = null;
        stationary.forEach(node => {
            const size=nodeSize(node), x=node.position?.x||0, y=node.position?.y||0;
            const other={left:x,right:x+size.width,top:y,bottom:y+size.height};
            const overlapY=Math.min(group.bottom,other.bottom)-Math.max(group.top,other.top)>0;
            const overlapX=Math.min(group.right,other.right)-Math.max(group.left,other.left)>0;
            if(overlapY) {
                const gap=other.left>=group.right?{value:other.left-group.right,start:group.right,end:other.left,axis:'x'}:
                    group.left>=other.right?{value:group.left-other.right,start:other.right,end:group.left,axis:'x'}:null;
                if(gap&&gap.value>0&&(!horizontalGap||gap.value<horizontalGap.value))horizontalGap=gap;
            }
            if(overlapX) {
                const gap=other.top>=group.bottom?{value:other.top-group.bottom,start:group.bottom,end:other.top,axis:'y'}:
                    group.top>=other.bottom?{value:group.top-other.bottom,start:other.bottom,end:group.top,axis:'y'}:null;
                if(gap&&gap.value>0&&(!verticalGap||gap.value<verticalGap.value))verticalGap=gap;
            }
        });
        if(horizontalGap) {
            const line=document.createElement('div');line.className='spacing-guide horizontal';
            line.style.left=horizontalGap.start+'px';line.style.top=(group.top+group.bottom)/2+'px';
            line.style.width=horizontalGap.value+'px';layer.append(line);
            const label=document.createElement('div');label.className='spacing-guide-label';
            label.textContent=Math.round(horizontalGap.value)+' px';
            label.style.left=((horizontalGap.start+horizontalGap.end)/2)+'px';label.style.top=((group.top+group.bottom)/2+5)+'px';layer.append(label);
        }
        if(verticalGap) {
            const line=document.createElement('div');line.className='spacing-guide vertical';
            line.style.left=(group.left+group.right)/2+'px';line.style.top=verticalGap.start+'px';
            line.style.height=verticalGap.value+'px';layer.append(line);
            const label=document.createElement('div');label.className='spacing-guide-label';
            label.textContent=Math.round(verticalGap.value)+' px';
            label.style.left=((group.left+group.right)/2+5)+'px';label.style.top=((verticalGap.start+verticalGap.end)/2)+'px';layer.append(label);
        }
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
                node.position = { x: Math.max(20, snapValue(point.x - 110)), y: Math.max(20, snapValue(point.y - 25)) };
                markDirty();
                renderNodes();
            }
        } else if (resourceId) addNode('source', point.x - 110, point.y - 25, resourceId);
        else if (nodeType) addNode(nodeType, point.x - 110, point.y - 25);
    });
    byId('canvasViewport').addEventListener('pointerdown', event => {
        if (event.button !== 0 || event.target.closest('.node-card') || event.target.closest('.edge-hit')) return;
        if (event.shiftKey) { beginBoxSelect(event); return; }
        const viewport = byId('canvasViewport');
        state.pan = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop, moved: false };
        viewport.setPointerCapture(event.pointerId);
    });
    byId('canvasViewport').addEventListener('pointermove', event => {
        if (state.boxSelect) { updateBoxSelect(event); return; }
        if (!state.pan || state.pan.pointerId !== event.pointerId) return;
        const dx = event.clientX - state.pan.x;
        const dy = event.clientY - state.pan.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) state.pan.moved = true;
        if (state.pan.moved) {
            byId('canvasViewport').classList.add('panning');
            byId('canvasViewport').scrollLeft = state.pan.left - dx;
            byId('canvasViewport').scrollTop = state.pan.top - dy;
        }
    });
    function endPan(event) {
        if (!state.pan || state.pan.pointerId !== event.pointerId) return;
        state.suppressCanvasClick = state.pan.moved;
        state.pan = null;
        byId('canvasViewport').classList.remove('panning');
    }
    byId('canvasViewport').addEventListener('pointerup', event => { if(state.boxSelect)endBoxSelect(event);else endPan(event); });
    byId('canvasViewport').addEventListener('pointercancel', event => { if(state.boxSelect)endBoxSelect(event);else endPan(event); });
    byId('nodeLayer').addEventListener('pointermove', moveGroupDrag);
    byId('nodeLayer').addEventListener('pointerup', endGroupDrag);
    byId('nodeLayer').addEventListener('pointercancel', endGroupDrag);
    byId('canvas').addEventListener('click', () => {
        if (state.suppressCanvasClick) { state.suppressCanvasClick = false; return; }
        if (state.connectMode) {
            state.connectMode = false;
            state.connectFrom = null;
            byId('connectBtn').classList.remove('connecting');
            render();
        } else {
            state.selectedNodeId = null;
            state.selectedNodeIds = [];
            state.selectedEdgeId = null;
            renderNodes();
            renderProperties();
            renderEdges();
        }
    });
    byId('zoomInBtn').addEventListener('click', () => setZoom(state.zoom + 0.1));
    byId('zoomOutBtn').addEventListener('click', () => setZoom(state.zoom - 0.1));
    byId('fitCanvasBtn').addEventListener('click', fitCanvas);
    byId('autoLayoutBtn').addEventListener('click', autoLayout);
    byId('snapGridBtn').addEventListener('click', () => { state.snapToGrid=!state.snapToGrid; byId('snapGridBtn').classList.toggle('active',state.snapToGrid); byId('snapGridBtn').setAttribute('aria-pressed',String(state.snapToGrid)); });
    byId('createGroupBtn').addEventListener('click', () => {
        const selected = state.workflow.nodes.filter(node => state.selectedNodeIds.includes(node.id));
        if (selected.length < 2) { vscode.postMessage({ command: 'error', message: 'Hãy chọn ít nhất hai node để tạo nhóm.' }); return; }
        const name = byId('groupNameInput').value;
        if (!name || !name.trim()) { byId('groupNameInput').focus(); return; }
        const groups = ensureWorkflowGroups();
        const previousGroupIds = new Set(selected.map(node => node.groupId).filter(Boolean));
        const group = { id: makeId(), name: name.trim().slice(0, 100), collapsed: false };
        groups.push(group);
        byId('groupNameInput').value = 'Nhóm mới';
        selected.forEach(node => { node.groupId = group.id; });
        state.workflow.groups = groups.filter(item => !previousGroupIds.has(item.id) || state.workflow.nodes.some(node => node.groupId === item.id));
        markDirty(); render();
    });
    byId('renameGroupBtn').addEventListener('click', () => {
        const node = state.workflow.nodes.find(item => item.id === state.selectedNodeId);
        const group = node ? groupForNode(node) : null;
        const name = byId('groupNameInput').value.trim();
        if (!group || !name) return;
        group.name = name.slice(0, 100);
        markDirty(); render();
    });
    byId('toggleGroupBtn').addEventListener('click', () => {
        const node = state.workflow.nodes.find(item => item.id === state.selectedNodeId);
        const group = node ? groupForNode(node) : null;
        if (!group) return;
        group.collapsed = !group.collapsed;
        markDirty(); render();
    });
    byId('ungroupBtn').addEventListener('click', () => {
        const node = state.workflow.nodes.find(item => item.id === state.selectedNodeId);
        const group = node ? groupForNode(node) : null;
        if (!group) return;
        groupNodes(group.id).forEach(item => { delete item.groupId; });
        state.workflow.groups = ensureWorkflowGroups().filter(item => item.id !== group.id);
        markDirty(); render();
    });
    byId('alignBtn').addEventListener('click', () => {
        const action = byId('alignAction').value;
        if (state.selectedNodeIds.length < 2) return;
        alignSelectedNodes(action);
    });
    byId('undoBtn').addEventListener('click', undo);
    byId('redoBtn').addEventListener('click', redo);
    window.addEventListener('keydown', event => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
        const target = event.target;
        const editing = target && (target.matches('input, textarea, select') || target.isContentEditable);
        if (editing) return;
        const key = event.key.toLowerCase();
        if (key === 'z' && !event.shiftKey) { event.preventDefault(); undo(); }
        else if (key === 'y' || (key === 'z' && event.shiftKey)) { event.preventDefault(); redo(); }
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
        state.selectedNodeIds = [];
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
            ensureWorkflowGroups();
            state.resources = message.resources || [];
            state.connections = message.connections || [];
            state.metadataByNode = {};
            state.metadataPending = {};
            state.selectedNodeIds = [];
            state.historyPast = [];
            state.historyFuture = [];
            state.historyCurrent = JSON.stringify(state.workflow);
            state.zoom = 1;
            byId('canvas').style.zoom = '1';
            byId('zoomLabel').textContent = '100%';
            updateHistoryButtons();
            byId('workflowTitle').textContent = state.workflow.name;
            byId('workflowMeta').textContent = state.workflow.nodes.length + ' nodes · ' + state.workflow.edges.length + ' edges';
            renderResources();
            render();
            clearDirty();
        } else if (message.command === 'metadataResult') {
            state.metadataPending[message.nodeId] = null;
            const currentNode=state.workflow.nodes.find(item=>item.id===message.nodeId);
            const currentKey=currentNode?metadataIdentity(currentNode):'';
            if(currentNode && message.requestKey===currentKey){
                state.metadataByNode[message.nodeId]={...message.metadata,requestKey:currentKey};
                if(state.selectedNodeId===message.nodeId)renderProperties();
                else {const selected=state.workflow.nodes.find(item=>item.id===state.selectedNodeId);if(selected&&isDownstreamOf(selected,message.nodeId))renderProperties();}
            } else if(currentNode) requestNodeMetadata(currentNode);
        } else if (message.command === 'metadataError') {
            if(state.metadataPending[message.nodeId]===message.requestKey) state.metadataPending[message.nodeId]=null;
            const host=byId('structuredConfig');showStructuredError(host,message.message||'Không thể tải metadata.');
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
