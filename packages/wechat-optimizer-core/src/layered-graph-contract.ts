/** DSH 和 Inspector 共用的只读图查询边界；实现方不得绕过该边界返回全量图。 */
export interface LayeredGraphQueryInput {
  graphRef?: string
  stage?: 'before' | 'plan' | 'after'
  layer?: 'source' | 'bundle' | 'artifact'
  nodeId?: string
  depth?: number
  maxNodes?: number
  maxRelations?: number
  continuationToken?: string
}

export interface LayeredGraphQueryResult<TNode = unknown, TRelation = unknown> {
  graphRef: string
  fingerprint: string
  nodes: readonly TNode[]
  relations: readonly TRelation[]
  totalNodes: number
  totalRelations: number
  truncated: boolean
  continuationToken?: string
  diagnostics: readonly string[]
}

export interface LayeredGraphSummary {
  graphRef: string
  fingerprint: string
  availableLayers: readonly ('source' | 'bundle' | 'artifact')[]
  nodeCount: number
  relationCount: number
  diagnosticsCount: number
  coverage?: Readonly<Record<string, number>>
}

export const LAYERED_GRAPH_QUERY_LIMITS = {
  maxNodes: 500,
  maxRelations: 1000,
  maxDepth: 10,
} as const

export function normalizeLayeredGraphQuery(input: LayeredGraphQueryInput = {}): Required<Pick<LayeredGraphQueryInput, 'depth' | 'maxNodes' | 'maxRelations'>> & Omit<LayeredGraphQueryInput, 'depth' | 'maxNodes' | 'maxRelations'> {
  return {
    ...input,
    depth: clampInteger(input.depth, 1, LAYERED_GRAPH_QUERY_LIMITS.maxDepth, 3),
    maxNodes: clampInteger(input.maxNodes, 1, LAYERED_GRAPH_QUERY_LIMITS.maxNodes, LAYERED_GRAPH_QUERY_LIMITS.maxNodes),
    maxRelations: clampInteger(input.maxRelations, 1, LAYERED_GRAPH_QUERY_LIMITS.maxRelations, LAYERED_GRAPH_QUERY_LIMITS.maxRelations),
  }
}

function clampInteger(value: number | undefined, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value))
    return fallback
  return Math.min(max, Math.max(min, Math.trunc(value!)))
}
