export type DshLayer = 'source' | 'bundle' | 'artifact'
export type DshStage = 'before' | 'plan' | 'after'
export type DshToolName = 'experiment-summary' | 'compare-runs' | 'hotspots' | 'bounded-graph-query' | 'trace' | 'diagnostics' | 'render-graph-descriptor'

export interface DshQueryInput {
  graphRef?: string
  stage?: DshStage
  layer?: DshLayer
  nodeId?: string
  subpackage?: string
  packageName?: string
  relationKind?: string
  depth?: number
  maxNodes?: number
  maxRelations?: number
  continuationToken?: string
}

export interface DshCallInput extends DshQueryInput {
  root?: string
  baselineRoot?: string
  comparisonRoot?: string
  baselineRun?: string
  comparisonRun?: string
}

export interface DshEvidence {
  id: string
  kind: 'report' | 'node' | 'relation' | 'diagnostic' | 'measurement'
  ref: string
}

export interface DshCanonicalResult<TNode = unknown, TRelation = unknown> {
  graphRef: string
  fingerprint: string
  nodes: readonly TNode[]
  relations: readonly TRelation[]
  totalNodes: number
  totalRelations: number
  truncated: boolean
  continuationToken?: string
  diagnostics: readonly string[]
  evidence: readonly DshEvidence[]
}

export interface DshRenderGraphDescriptor {
  schemaVersion: 1
  graphRef: string
  fingerprint: string
  nodes: readonly { id: string, label?: string, layer?: DshLayer, scope?: string }[]
  edges: readonly { id: string, source: string, target: string, kind?: string }[]
  totalNodes: number
  totalRelations: number
  diagnostics: readonly string[]
  evidence: readonly DshEvidence[]
  truncated: boolean
  continuationToken?: string
}

export interface DshExperimentSummary {
  schemaVersion: 1
  graphRef: string
  fingerprint: string
  availableLayers: readonly DshLayer[]
  nodeCount: number
  relationCount: number
  diagnosticsCount: number
  coverage?: Readonly<Record<string, number | Readonly<Record<string, number>>>>
  evidence: readonly DshEvidence[]
}

export interface DshRunComparison {
  schemaVersion: 1
  baseline: DshExperimentSummary
  comparison: DshExperimentSummary
  sizeComparison?: unknown
  evidence: readonly DshEvidence[]
}

export const DSH_QUERY_LIMITS = { maxNodes: 500, maxRelations: 1000, maxDepth: 10 } as const

export function normalizeDshQuery(input: DshQueryInput = {}): Required<Pick<DshQueryInput, 'depth' | 'maxNodes' | 'maxRelations'>> & Omit<DshQueryInput, 'depth' | 'maxNodes' | 'maxRelations'> {
  return {
    ...input,
    depth: clamp(input.depth, 1, DSH_QUERY_LIMITS.maxDepth, 3),
    maxNodes: clamp(input.maxNodes, 1, DSH_QUERY_LIMITS.maxNodes, DSH_QUERY_LIMITS.maxNodes),
    maxRelations: clamp(input.maxRelations, 1, DSH_QUERY_LIMITS.maxRelations, DSH_QUERY_LIMITS.maxRelations),
  }
}

function clamp(value: number | undefined, min: number, max: number, fallback: number) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.trunc(value!))) : fallback
}
