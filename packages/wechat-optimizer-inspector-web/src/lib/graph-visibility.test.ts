import type { SemanticGraph } from './graph-adapter'
// src/lib/graph-visibility.test.ts
import type { GraphStageReport } from './graph-model'
import { describe, expect, it } from 'vitest'
import { createSemanticGraph } from './graph-adapter'
import { createRelationIndex } from './graph-index'
import { computeVisibleNodeIds, matchesGroup, visibleEdges } from './graph-visibility'

function buildGraph(): SemanticGraph {
  const report: GraphStageReport = {
    stage: 'after',
    nodes: [
      { id: 'app.vue', isEntry: true },
      { id: 'pagesA/a.vue', subpackage: 'pagesA' },
      { id: 'pagesA/b.vue', subpackage: 'pagesA' },
      { id: 'pagesB/c.vue', subpackage: 'pagesB' },
      { id: 'node_modules/vue/index.js', packageName: 'vue' },
    ],
    links: [
      { source: 'app.vue', target: 'pagesA/a.vue' },
      { source: 'pagesA/a.vue', target: 'pagesA/b.vue' },
      { source: 'pagesA/b.vue', target: 'pagesB/c.vue' },
      { source: 'pagesB/c.vue', target: 'node_modules/vue/index.js' },
    ],
    diagnostics: [],
  }
  return createSemanticGraph({ report })
}

describe('matchesGroup', () => {
  it('matches main, subpackage and package scopes', () => {
    expect(matchesGroup({}, '')).toBe(true)
    expect(matchesGroup({}, 'main')).toBe(true)
    expect(matchesGroup({ subpackage: 'pagesA' }, 'main')).toBe(false)
    expect(matchesGroup({ subpackage: 'pagesA' }, 'pagesA')).toBe(true)
    expect(matchesGroup({ packageName: 'vue' }, 'vue')).toBe(true)
  })
})

describe('computeVisibleNodeIds', () => {
  it('filters by selected group', () => {
    const graph = buildGraph()
    const result = computeVisibleNodeIds({
      graph,
      index: createRelationIndex(graph.edges),
      selectedGroup: 'pagesA',
      query: '',
      focusedNodeId: '',
      pinnedNodeId: '',
      locatedNodeId: '',
      maxVisibleNodes: 160,
    })
    expect(result.visibleNodeIds).toEqual(new Set(['pagesA/a.vue', 'pagesA/b.vue']))
    expect(result.truncated).toBe(false)
  })

  it('filters by query against id and label', () => {
    const graph = buildGraph()
    const result = computeVisibleNodeIds({
      graph,
      index: createRelationIndex(graph.edges),
      selectedGroup: '',
      query: 'vue/index',
      focusedNodeId: '',
      pinnedNodeId: '',
      locatedNodeId: '',
      maxVisibleNodes: 160,
    })
    expect(result.visibleNodeIds).toEqual(new Set(['node_modules/vue/index.js']))
  })

  it('shrinks to the focus neighborhood while keeping forced nodes', () => {
    const graph = buildGraph()
    const result = computeVisibleNodeIds({
      graph,
      index: createRelationIndex(graph.edges),
      selectedGroup: '',
      query: '',
      focusedNodeId: 'pagesA/a.vue',
      pinnedNodeId: 'pagesB/c.vue',
      locatedNodeId: '',
      maxVisibleNodes: 160,
    })
    expect(result.visibleNodeIds).toEqual(new Set(['app.vue', 'pagesA/a.vue', 'pagesA/b.vue', 'pagesB/c.vue']))
  })

  it('truncates by degree and always keeps pinned/located nodes', () => {
    const graph = buildGraph()
    const result = computeVisibleNodeIds({
      graph,
      index: createRelationIndex(graph.edges),
      selectedGroup: '',
      query: '',
      focusedNodeId: '',
      pinnedNodeId: 'node_modules/vue/index.js',
      locatedNodeId: 'pagesA/a.vue',
      maxVisibleNodes: 3,
    })
    expect(result.truncated).toBe(true)
    expect(result.visibleNodeIds.has('node_modules/vue/index.js')).toBe(true)
    expect(result.visibleNodeIds.has('pagesA/a.vue')).toBe(true)
    expect(result.visibleNodeIds.size).toBeLessThanOrEqual(4)
  })

  it('includes extra expansion nodes even outside the group filter', () => {
    const graph = buildGraph()
    const result = computeVisibleNodeIds({
      graph,
      index: createRelationIndex(graph.edges),
      selectedGroup: 'pagesA',
      query: '',
      focusedNodeId: '',
      pinnedNodeId: '',
      locatedNodeId: '',
      extraNodeIds: ['pagesB/c.vue'],
      maxVisibleNodes: 160,
    })
    expect(result.visibleNodeIds.has('pagesB/c.vue')).toBe(true)
  })
})

describe('visibleEdges', () => {
  it('keeps only edges between visible nodes', () => {
    const graph = buildGraph()
    const subset = new Set(['app.vue', 'pagesA/a.vue'])
    expect(visibleEdges(graph.edges, subset)).toHaveLength(1)
  })
})
