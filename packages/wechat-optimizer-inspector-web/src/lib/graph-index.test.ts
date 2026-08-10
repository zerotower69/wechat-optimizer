// src/lib/graph-index.test.ts
import type { SemanticGraphEdge } from './graph-adapter'
import { describe, expect, it } from 'vitest'
import { createRelationIndex } from './graph-index'

function edge(source: string, target: string): SemanticGraphEdge {
  return { id: `${source}->${target}`, source, target }
}

describe('createRelationIndex', () => {
  const edges = [edge('app', 'a'), edge('app', 'b'), edge('a', 'c'), edge('b', 'c')]

  it('indexes inbound and outbound edges per node', () => {
    const index = createRelationIndex(edges)
    expect(index.inboundOf('c').map(item => item.source)).toEqual(['a', 'b'])
    expect(index.outboundOf('app').map(item => item.target)).toEqual(['a', 'b'])
    expect(index.inboundOf('app')).toEqual([])
    expect(index.outboundOf('missing')).toEqual([])
  })

  it('computes undirected one-hop neighbors', () => {
    const index = createRelationIndex(edges)
    expect(index.neighborIdsOf('c')).toEqual(new Set(['a', 'b']))
    expect(index.neighborIdsOf('app')).toEqual(new Set(['a', 'b']))
    expect(index.neighborIdsOf('missing')).toEqual(new Set())
  })

  it('stays complete even when callers only render a visible subset', () => {
    const index = createRelationIndex(edges)
    const visibleSubset = new Set(['app', 'a'])
    // 索引基于完整边集构建：可见集合只影响渲染，不影响索引结果
    expect(index.inboundOf('c')).toHaveLength(2)
    expect(visibleSubset.has('c')).toBe(false)
  })

  it('exposes the immutable edge list', () => {
    const index = createRelationIndex(edges)
    expect(index.edges).toEqual(edges)
  })
})
