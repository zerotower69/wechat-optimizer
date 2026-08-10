// src/lib/graph-export.test.ts
import type { SemanticGraph } from './graph-adapter'
import { describe, expect, it } from 'vitest'
import { buildSvgSnapshot } from './graph-export'
import { defaultGraphPreferences } from './graph-preferences'

function makeGraph(): SemanticGraph {
  return {
    stage: 'after',
    nodes: [
      {
        id: 'a.vue',
        path: 'a.vue',
        label: 'a.vue',
        source: 'source',
        fileType: 'vue',
        isEntry: true,
        sourceTags: ['SOURCE'],
        statusTags: ['ENTRY'],
        inDegree: 0,
        outDegree: 1,
        radius: 15,
      },
      {
        id: 'b.js',
        path: 'b.js',
        label: 'b.js',
        source: 'npm',
        fileType: 'js',
        packageName: 'vue',
        isEntry: false,
        sourceTags: ['NPM'],
        statusTags: [],
        inDegree: 1,
        outDegree: 0,
        radius: 15,
      },
    ],
    edges: [{ id: 'a->b', source: 'a.vue', target: 'b.js' }],
    nodeIndex: new Map(),
  }
}

describe('buildSvgSnapshot', () => {
  const positions = { 'a.vue': { x: 0, y: 0 }, 'b.js': { x: 120, y: 80 } }
  const palette = defaultGraphPreferences().palette

  it('renders nodes with source palette strokes and edge arrows', () => {
    const svg = buildSvgSnapshot({ graph: makeGraph(), positions, palette })
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"')
    expect(svg).toContain('marker-end')
    expect(svg).toContain(palette.source.toUpperCase())
    expect(svg).toContain(palette.npm.toUpperCase())
    expect(svg.match(/<circle/g)?.length).toBe(2)
  })

  it('skips nodes without positions and edges touching them', () => {
    const svg = buildSvgSnapshot({ graph: makeGraph(), positions: { 'a.vue': { x: 0, y: 0 } }, palette })
    expect(svg.match(/<circle/g)?.length).toBe(1)
    expect(svg).not.toContain('<line')
  })

  it('renders an empty placeholder without positions', () => {
    const svg = buildSvgSnapshot({ graph: makeGraph(), positions: {}, palette })
    expect(svg).toContain('empty graph')
  })
})
