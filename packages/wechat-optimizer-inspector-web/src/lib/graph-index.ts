// src/lib/graph-index.ts
import type { SemanticGraphEdge } from './graph-adapter'

export interface RelationIndex {
  readonly edges: readonly SemanticGraphEdge[]
  inboundOf: (nodeId: string) => SemanticGraphEdge[]
  outboundOf: (nodeId: string) => SemanticGraphEdge[]
  neighborIdsOf: (nodeId: string) => Set<string>
}

/** 基于完整边集构建关系索引；可见节点集合只影响渲染，不影响索引内容。 */
export function createRelationIndex(edges: readonly SemanticGraphEdge[]): RelationIndex {
  const inbound = new Map<string, SemanticGraphEdge[]>()
  const outbound = new Map<string, SemanticGraphEdge[]>()
  const neighbors = new Map<string, Set<string>>()
  for (const edge of edges) {
    pushEdge(outbound, edge.source, edge)
    pushEdge(inbound, edge.target, edge)
    addNeighbor(neighbors, edge.source, edge.target)
    addNeighbor(neighbors, edge.target, edge.source)
  }
  return {
    edges,
    inboundOf: nodeId => inbound.get(nodeId) ?? [],
    outboundOf: nodeId => outbound.get(nodeId) ?? [],
    neighborIdsOf: nodeId => neighbors.get(nodeId) ?? new Set(),
  }
}

function pushEdge(bucket: Map<string, SemanticGraphEdge[]>, key: string, edge: SemanticGraphEdge) {
  const list = bucket.get(key) ?? []
  list.push(edge)
  bucket.set(key, list)
}

function addNeighbor(bucket: Map<string, Set<string>>, source: string, target: string) {
  const set = bucket.get(source) ?? new Set<string>()
  set.add(target)
  bucket.set(source, set)
}
