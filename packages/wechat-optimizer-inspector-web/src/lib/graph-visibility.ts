// src/lib/graph-visibility.ts
import type { SemanticGraph, SemanticGraphEdge, SemanticGraphNode } from './graph-adapter'
import type { RelationIndex } from './graph-index'

export interface VisibilityInput {
  graph: SemanticGraph
  index: RelationIndex
  selectedGroup: string
  query: string
  focusedNodeId: string
  pinnedNodeId: string
  locatedNodeId: string
  extraNodeIds?: readonly string[]
  maxVisibleNodes: number
}

export interface VisibilityResult {
  visibleNodeIds: Set<string>
  truncated: boolean
}

export function matchesGroup(node: { subpackage?: string, packageName?: string }, key: string): boolean {
  if (key === '')
    return true
  if (key === 'main')
    return !node.subpackage && !node.packageName
  return node.subpackage === key || node.packageName === key
}

/**
 * 按分包/分组、查询、聚焦邻域与节点上限产生当前交给图引擎的节点集合。
 * 固定节点、定位节点、聚焦中心与临时展开节点强制保留，不受截断影响。
 */
export function computeVisibleNodeIds(input: VisibilityInput): VisibilityResult {
  const { graph, index } = input
  let candidates = graph.nodes.filter(node => matchesGroup(node, input.selectedGroup))
  const query = input.query.trim().toLowerCase()
  if (query)
    candidates = candidates.filter(node => node.id.toLowerCase().includes(query) || node.label.toLowerCase().includes(query))
  if (input.focusedNodeId && graph.nodeIndex.has(input.focusedNodeId)) {
    const neighborhood = new Set([input.focusedNodeId, ...index.neighborIdsOf(input.focusedNodeId)])
    candidates = candidates.filter(node => neighborhood.has(node.id))
  }
  const forced = [input.pinnedNodeId, input.focusedNodeId, input.locatedNodeId, ...(input.extraNodeIds ?? [])]
  const present = new Set(candidates.map(node => node.id))
  for (const nodeId of forced) {
    if (nodeId && graph.nodeIndex.has(nodeId) && !present.has(nodeId)) {
      candidates.push(graph.nodeIndex.get(nodeId)!)
      present.add(nodeId)
    }
  }
  const limit = Math.max(1, Math.floor(input.maxVisibleNodes) || 1)
  if (candidates.length <= limit)
    return { visibleNodeIds: new Set(candidates.map(node => node.id)), truncated: false }
  const ranked = [...candidates].sort((left, right) => degree(right) - degree(left) || left.id.localeCompare(right.id))
  const kept = new Set(ranked.slice(0, limit).map(node => node.id))
  for (const nodeId of forced) {
    if (nodeId && graph.nodeIndex.has(nodeId))
      kept.add(nodeId)
  }
  return { visibleNodeIds: kept, truncated: true }
}

export function visibleEdges(edges: readonly SemanticGraphEdge[], visibleNodeIds: Set<string>): SemanticGraphEdge[] {
  return edges.filter(edge => visibleNodeIds.has(edge.source) && visibleNodeIds.has(edge.target))
}

function degree(node: SemanticGraphNode): number {
  return node.inDegree + node.outDegree
}
