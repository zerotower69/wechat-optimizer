/** DSH 和 Inspector 共用的只读图查询边界；实现方不得绕过该边界返回全量图。 */
export interface LayeredGraphQueryInput {
  graphRef?: string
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
