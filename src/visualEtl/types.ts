export type VisualEtlNodeType = 'source' | 'transform' | 'join' | 'derivedSource' | 'destination' | 'subworkflowInput' | 'subworkflowOutput';

export type VisualEtlFilterOperator =
    | 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte'
    | 'contains' | 'startsWith' | 'endsWith'
    | 'isNull' | 'isNotNull' | 'in' | 'notIn' | 'between';

export interface VisualEtlSourceFilter {
    id: string;
    column: string;
    operator: VisualEtlFilterOperator;
    value?: string | number | boolean | null;
    secondValue?: string | number | boolean | null;
    values?: Array<string | number | boolean | null>;
}

export interface VisualEtlNodeBase {
    id: string;
    type: VisualEtlNodeType;
    name: string;
    position: { x: number; y: number };
    /** Optional visual grouping metadata; does not alter execution dependencies. */
    groupId?: string;
}

/** Reads exactly one physical Table Resource. It never joins, transforms, or writes. */
export interface VisualEtlSourceNode extends VisualEtlNodeBase {
    type: 'source';
    config: {
        resourceId: string;
        selectedColumns?: string[];
        filters?: VisualEtlSourceFilter[];
        filterLogic?: 'and' | 'or';
        orderBy?: Array<{ column: string; direction: 'asc' | 'desc' }>;
        rowLimit?: number;
        batchSize?: number;
        partition?: {
            strategy: 'auto' | 'sequential' | 'keyset' | 'range' | 'hash';
            keyColumns?: string[];
            partitionCount?: number;
        };
    };
}

export interface VisualEtlTransformNode extends VisualEtlNodeBase {
    type: 'transform';
    config: {
        operation: 'select' | 'filter' | 'derive' | 'aggregate' | 'sort' | 'customSql';
        expression?: string;
        columns?: string[];
        /** Aggregate grouping and measures are structured so the engine can stream safely. */
        groupBy?: string[];
        aggregates?: Array<{ column: string; operation: 'sum' | 'count' | 'min' | 'max' | 'avg'; outputColumn: string }>;
        filters?: VisualEtlSourceFilter[];
        filterLogic?: 'and' | 'or';
        derivedColumns?: Array<{ outputColumn: string; expression: string }>;
        sortBy?: Array<{ column: string; direction: 'asc' | 'desc' }>;
    };
}

export interface VisualEtlJoinNode extends VisualEtlNodeBase {
    type: 'join';
    config: {
        joinType: 'inner' | 'left' | 'right' | 'full';
        /** Upstream node IDs define deterministic left/right semantics. */
        leftInputNodeId?: string;
        rightInputNodeId?: string;
        /** Composite equality keys; SQL NULL values never match. */
        keys?: Array<{ leftColumn: string; rightColumn: string }>;
        /** Legacy placeholder retained for forward compatibility; raw SQL is not executed. */
        condition?: string;
    };
}

/**
 * Optional named/materialized boundary for a stream produced by an upstream node.
 * It is reusable by multiple downstream branches and does not read a database table.
 */
export interface VisualEtlDerivedSourceNode extends VisualEtlNodeBase {
    type: 'derivedSource';
    config: {
        reuse: boolean;
        materialization: 'auto' | 'memory' | 'disk';
        description?: string;
    };
}

export interface VisualEtlDestinationNode extends VisualEtlNodeBase {
    type: 'destination';
    config: {
        connectionKey?: string;
        schema?: string;
        table?: string;
        writeMode: 'append' | 'replace' | 'upsert';
        /** Upsert key must exactly match a primary or non-partial unique index. */
        keyColumns?: string[];
        /** Optional source-to-target column renames, useful after Join. */
        columnMappings?: Array<{ sourceColumn: string; targetColumn: string }>;
        /** Number of rows per bounded SQL batch. Defaults to 500. */
        batchSize?: number;
    };
}


/** Runtime boundary node: receives a parent-provided block stream for one input port. */
export interface VisualEtlSubworkflowInputNode extends VisualEtlNodeBase {
    type: 'subworkflowInput';
    config: { portId: string };
}

/** Runtime boundary node: publishes its single upstream block stream as one output port. */
export interface VisualEtlSubworkflowOutputNode extends VisualEtlNodeBase {
    type: 'subworkflowOutput';
    config: { portId: string };
}

export type VisualEtlNode =
    | VisualEtlSourceNode
    | VisualEtlTransformNode
    | VisualEtlJoinNode
    | VisualEtlDerivedSourceNode
    | VisualEtlDestinationNode
    | VisualEtlSubworkflowInputNode
    | VisualEtlSubworkflowOutputNode;

export interface VisualEtlEdge {
    id: string;
    sourceNodeId: string;
    targetNodeId: string;
    sourcePort?: string;
    targetPort?: string;
}

export interface VisualEtlNodeGroup {
    id: string;
    name: string;
    collapsed?: boolean;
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
    /** Optional canvas organization; absent in legacy workflows. */
    groups?: VisualEtlNodeGroup[];
}

export interface VisualEtlValidationIssue {
    code: string;
    message: string;
    nodeId?: string;
    edgeId?: string;
}


/** Column-level schema exposed by a Subworkflow stream port. */
export interface VisualEtlSubworkflowColumn {
    name: string;
    dataType: string;
    nullable?: boolean;
}

/** Public port contract for a reusable Visual ETL Subworkflow. */
export interface VisualEtlSubworkflowPort {
    id: string;
    name: string;
    /** Port payload kind; rowset is the standard block-stream contract. */
    dataType: string;
    /** Optional explicit rowset schema. */
    columns?: VisualEtlSubworkflowColumn[];
    required?: boolean;
    description?: string;
    /** Optional design-time binding to a node in the embedded workflow. */
    nodeId?: string;
    column?: string;
}

/**
 * Reusable workflow template stored independently from ordinary workflows.
 * The embedded graph is a snapshot so later edits to the source workflow do not mutate it.
 */
export interface VisualEtlSubworkflow {
    formatVersion: 1;
    id: string;
    name: string;
    description?: string;
    version: number;
    createdAt: string;
    updatedAt: string;
    sourceWorkflowId: string;
    inputs: VisualEtlSubworkflowPort[];
    outputs: VisualEtlSubworkflowPort[];
    workflow: VisualEtlWorkflow;
}
