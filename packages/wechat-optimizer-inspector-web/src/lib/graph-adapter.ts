// src/lib/graph-adapter.ts
import type { GraphStageNode, GraphStageReport } from './graph-model'
import type { StrategyDecisionInput } from './node-decisions'

export type AnalysisStageName = GraphStageReport['stage']
export type GraphNodeSource = 'source' | 'npm' | 'chunk' | 'virtual' | 'asset' | 'unresolved'
export type GraphFileType = 'vue' | 'ts' | 'js' | 'json' | 'css' | 'wxml' | 'wxss' | 'image' | 'font' | 'other'
export type GraphSourceTag = 'SOURCE' | 'NPM' | 'CHUNK' | 'VIRTUAL' | 'ASSET' | 'UNRESOLVED'
export type GraphStatusTag = 'MOVED' | 'CONFLICT' | 'ENTRY' | 'DUPLICATE' | 'RETAINED' | 'SKIPPED'

export function canViewSource(node: Pick<SemanticGraphNode, 'source'>): boolean {
  return node.source === 'source' || node.source === 'npm'
}

export interface SemanticGraphNode {
  id: string
  path: string
  label: string
  source: GraphNodeSource
  fileType: GraphFileType
  subpackage?: string
  chunk?: string
  packageName?: string
  unresolvedReason?: string
  unresolvedMessage?: string
  isEntry: boolean
  sourceTags: GraphSourceTag[]
  statusTags: GraphStatusTag[]
  inDegree: number
  outDegree: number
  radius: number
}

export interface SemanticGraphEdge {
  id: string
  source: string
  target: string
}

export interface SemanticGraph {
  stage: AnalysisStageName
  nodes: SemanticGraphNode[]
  edges: SemanticGraphEdge[]
  nodeIndex: Map<string, SemanticGraphNode>
}

export interface GraphAdapterInput {
  report: GraphStageReport
  beforeReport?: GraphStageReport
  decisions?: readonly StrategyDecisionInput[]
}

const SOURCE_TAG_BY_SOURCE: Record<GraphNodeSource, GraphSourceTag> = {
  source: 'SOURCE',
  npm: 'NPM',
  chunk: 'CHUNK',
  virtual: 'VIRTUAL',
  asset: 'ASSET',
  unresolved: 'UNRESOLVED',
}

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'ico', 'bmp'])
const FONT_EXTENSIONS = new Set(['woff', 'woff2', 'ttf', 'otf', 'eot'])
const ASSET_EXTENSIONS = new Set([...IMAGE_EXTENSIONS, ...FONT_EXTENSIONS, 'mp3', 'wav', 'mp4'])
const STATUS_TAG_PRIORITY: GraphStatusTag[] = ['CONFLICT', 'MOVED', 'DUPLICATE', 'ENTRY', 'RETAINED', 'SKIPPED']

export function normalizeModuleId(value: string): string {
  return value.split('\\').join('/').split('?')[0]
}

export function extensionOf(node: Pick<GraphStageNode, 'id' | 'extension'>): string {
  if (node.extension)
    return node.extension.replace(/^\./, '').toLowerCase()
  const path = normalizeModuleId(node.id)
  const dot = path.lastIndexOf('.')
  const slash = path.lastIndexOf('/')
  if (dot <= slash || dot === path.length - 1)
    return ''
  return path.slice(dot + 1).toLowerCase()
}

export function classifySource(node: GraphStageNode): GraphNodeSource {
  if (node.id.startsWith('\0') || node.id.startsWith('virtual:') || node.id.startsWith('virtual/'))
    return 'virtual'
  const extension = extensionOf(node)
  if (ASSET_EXTENSIONS.has(extension))
    return 'asset'
  if (node.packageName)
    return 'npm'
  if (node.chunk && !extension)
    return 'chunk'
  if (extension || normalizeModuleId(node.id).includes('/'))
    return 'source'
  return 'unresolved'
}

function unresolvedDetails(node: GraphStageNode, source: GraphNodeSource): Pick<SemanticGraphNode, 'unresolvedReason' | 'unresolvedMessage'> {
  if (source !== 'unresolved')
    return {}
  return { unresolvedReason: node.unresolvedReason ?? 'unknown', unresolvedMessage: node.unresolvedMessage ?? '未提供具体原因（旧报告）' }
}

export function classifyFileType(node: GraphStageNode): GraphFileType {
  const extension = extensionOf(node)
  if (extension === 'vue')
    return 'vue'
  if (['ts', 'tsx', 'mts', 'cts'].includes(extension))
    return 'ts'
  if (['js', 'jsx', 'mjs', 'cjs'].includes(extension))
    return 'js'
  if (extension === 'json')
    return 'json'
  if (extension === 'wxss')
    return 'wxss'
  if (['css', 'less', 'scss', 'sass', 'styl'].includes(extension))
    return 'css'
  if (['wxml', 'html', 'htm'].includes(extension))
    return 'wxml'
  if (IMAGE_EXTENSIONS.has(extension))
    return 'image'
  if (FONT_EXTENSIONS.has(extension))
    return 'font'
  return 'other'
}

export function primaryStatusTag(tags: readonly GraphStatusTag[]): GraphStatusTag | undefined {
  for (const tag of STATUS_TAG_PRIORITY) {
    if (tags.includes(tag))
      return tag
  }
  return undefined
}

export function nodeRadius(inDegree: number, outDegree: number): number {
  const degree = inDegree + outDegree
  if (degree >= 12)
    return 26
  if (degree >= 5)
    return 20
  return 15
}

export function detectMovedIds(before: GraphStageReport | undefined, current: GraphStageReport): Set<string> {
  const moved = new Set<string>()
  if (!before)
    return moved
  const beforeById = new Map(before.nodes.map(node => [normalizeModuleId(node.id), node]))
  for (const node of current.nodes) {
    const previous = beforeById.get(normalizeModuleId(node.id))
    if (!previous)
      continue
    if (ownershipKey(previous) !== ownershipKey(node))
      moved.add(node.id)
  }
  return moved
}

export function createSemanticGraph(input: GraphAdapterInput): SemanticGraph {
  const { report } = input
  const decisions = input.decisions ?? []
  const movedCandidates = detectMovedIds(input.beforeReport, report)
  const nodeIds = new Set(report.nodes.map(node => node.id))
  const inbound = new Map<string, number>()
  const outbound = new Map<string, number>()
  const edges: SemanticGraphEdge[] = []
  const seenEdges = new Set<string>()
  for (const link of report.links) {
    if (!nodeIds.has(link.source) || !nodeIds.has(link.target))
      continue
    outbound.set(link.source, (outbound.get(link.source) ?? 0) + 1)
    inbound.set(link.target, (inbound.get(link.target) ?? 0) + 1)
    if (seenEdges.has(`${link.source}\u0000${link.target}`))
      continue
    seenEdges.add(`${link.source}\u0000${link.target}`)
    edges.push({ id: `${link.source}\u0000${link.target}`, source: link.source, target: link.target })
  }
  const duplicatePackages = findDuplicatePackages(report.nodes)
  const decisionIndex = indexDecisions(decisions)
  const nodes: SemanticGraphNode[] = report.nodes.map((node) => {
    const source = classifySource(node)
    const inDegree = inbound.get(node.id) ?? 0
    const outDegree = outbound.get(node.id) ?? 0
    const statuses = decisionStatuses(decisionIndex, node)
    const statusTags: GraphStatusTag[] = []
    if (node.isEntry)
      statusTags.push('ENTRY')
    if (movedCandidates.has(node.id))
      statusTags.push('MOVED')
    if (statuses.has('conflict'))
      statusTags.push('CONFLICT')
    if (node.packageName && duplicatePackages.has(node.packageName))
      statusTags.push('DUPLICATE')
    if (statuses.has('retained'))
      statusTags.push('RETAINED')
    if (statuses.has('skipped'))
      statusTags.push('SKIPPED')
    return {
      id: node.id,
      path: node.id,
      label: node.label || node.id,
      source,
      fileType: classifyFileType(node),
      subpackage: node.subpackage,
      chunk: node.chunk,
      packageName: node.packageName,
      ...unresolvedDetails(node, source),
      isEntry: Boolean(node.isEntry),
      sourceTags: [SOURCE_TAG_BY_SOURCE[source]],
      statusTags,
      inDegree,
      outDegree,
      radius: nodeRadius(inDegree, outDegree),
    }
  })
  return { stage: report.stage, nodes, edges, nodeIndex: new Map(nodes.map(node => [node.id, node])) }
}

export async function applyMovedVerification(
  graph: SemanticGraph,
  verify: (nodeId: string) => Promise<boolean> | boolean,
): Promise<SemanticGraph> {
  const movedNodes = graph.nodes.filter(node => node.statusTags.includes('MOVED'))
  if (movedNodes.length === 0)
    return graph
  const results = await Promise.all(movedNodes.map(async node => [node.id, await verify(node.id)] as const))
  const invalid = new Set(results.filter(([, ok]) => !ok).map(([id]) => id))
  if (invalid.size === 0)
    return graph
  const nodes = graph.nodes.map(node =>
    invalid.has(node.id)
      ? { ...node, statusTags: node.statusTags.filter(tag => tag !== 'MOVED') }
      : node,
  )
  return { ...graph, nodes, nodeIndex: new Map(nodes.map(node => [node.id, node])) }
}

function ownershipKey(node: GraphStageNode): string {
  return [node.subpackage ?? '', node.packageName ?? '', node.chunk ?? ''].join('\u0000')
}

function findDuplicatePackages(nodes: readonly GraphStageNode[]): Set<string> {
  const scopes = new Map<string, Set<string>>()
  for (const node of nodes) {
    if (!node.packageName)
      continue
    const scope = node.subpackage ?? '__main__'
    const bucket = scopes.get(node.packageName) ?? new Set<string>()
    bucket.add(scope)
    scopes.set(node.packageName, bucket)
  }
  return new Set([...scopes].filter(([, set]) => set.size > 1).map(([name]) => name))
}

function indexDecisions(decisions: readonly StrategyDecisionInput[]): Map<string, Set<string>> {
  const index = new Map<string, Set<string>>()
  for (const decision of decisions) {
    const status = (decision.status ?? 'applied').toLowerCase()
    const key = normalizeModuleId(decision.id)
    const bucket = index.get(key) ?? new Set<string>()
    bucket.add(status)
    index.set(key, bucket)
  }
  return index
}

function decisionStatuses(index: Map<string, Set<string>>, node: GraphStageNode): Set<string> {
  return index.get(normalizeModuleId(node.id)) ?? new Set()
}
