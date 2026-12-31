export type VisualEtlNodeType = 'source' | 'transform' | 'join' | 'destination';

export interface VisualEtlNodeBase {
    id: string;
    type: VisualEtlNodeType;
    name: string;
    position: { x: number; y: number };
}

export interface VisualEtlSourceNode extends VisualEtlNodeBase {
    type: 'source';
    config: {
        resourceId: string;
        resourceType: 'table' | 'view' | 'sqlFile';
    };
}

export interface VisualEtlTransformNode extends VisualEtlNodeBase {
    type: 'transform';
    config: {
        operation: 'select' | 'filter' | 'derive' | 'aggregate' | 'sort' | 'customSql';
        expression?: string;
        columns?: string[];
    };
}

export interface VisualEtlJoinNode extends VisualEtlNodeBase {
    type: 'join';
    config: {
        joinType: 'inner' | 'left' | 'right' | 'full';
        condition?: string;
    };
}

export interface VisualEtlDestinationNode extends VisualEtlNodeBase {
    type: 'destination';
    config: {
        connectionKey?: string;
        schema?: string;
        table?: string;
        writeMode: 'append' | 'replace' | 'upsert';
    };
}

export type VisualEtlNode =
    | VisualEtlSourceNode
    | VisualEtlTransformNode
    | VisualEtlJoinNode
    | VisualEtlDestinationNode;

export interface VisualEtlEdge {
    id: string;
    sourceNodeId: string;
    targetNodeId: string;
    sourcePort?: string;
    targetPort?: string;
}

export interface VisualEtlWorkflow {
    formatVersion: 1;
    id: string;
    name: string;
    description?: string;
    createdAt: string;
    updatedAt: string;
    nodes: VisualEtlNode[];
    edges: VisualEtlEdge[];
}

export interface VisualEtlValidationIssue {
    code: string;
    message: string;
    nodeId?: string;
    edgeId?: string;
}
