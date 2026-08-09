import { describe, expect, it } from 'vitest'
import { createGraphViewModel } from './graph-model'

const stage = {
  stage: 'after',
  nodes: [
    { id: 'src/main.ts', label: 'src/main.ts', scope: 'main' },
    { id: 'node_modules/swiper/index.js', label: 'swiper/index.js', scope: 'node-modules', packageName: 'swiper' },
    { id: 'pages-client/index.ts', label: 'pages-client/index.ts', scope: 'subpackage', subpackage: 'pages-client' },
    { id: 'pages-course/index.ts', label: 'pages-course/index.ts', scope: 'subpackage', subpackage: 'pages-course' },
  ],
  links: [
    { source: 'src/main.ts', target: 'node_modules/swiper/index.js', referenceType: 'static' },
    { source: 'node_modules/swiper/index.js', target: 'pages-client/index.ts', referenceType: 'static' },
  ],
  diagnostics: [],
  summary: { nodes: 4, links: 2, packages: 1, subpackages: 2, duplicatePackages: 0 },
}

describe('createGraphViewModel', () => {
  it('groups packages for the explorer and prefers a subpackage selection', () => {
    const model = createGraphViewModel(stage)
    expect(model.groups.map(group => [group.kind, group.items.map(item => item.key)])).toEqual([
      ['main', ['main']],
      ['subpackage', ['pages-client', 'pages-course']],
      ['third-party', ['swiper']],
    ])
    expect(model.selectedGroup).toBe('pages-client')
  })

  it('keeps the selected package and its direct dependency path visible', () => {
    const model = createGraphViewModel(stage, { selectedGroup: 'pages-client' })
    expect(model.nodes.map(node => node.id)).toEqual([
      'src/main.ts',
      'node_modules/swiper/index.js',
      'pages-client/index.ts',
    ])
    expect(model.links).toHaveLength(2)
    expect(model.nodes.every(node => Number.isFinite(node.x) && Number.isFinite(node.y))).toBe(true)
  })

  it('filters explorer items without corrupting the focused graph', () => {
    const model = createGraphViewModel(stage, { selectedGroup: 'pages-client', query: 'course' })
    expect(model.groups.flatMap(group => group.items.map(item => item.key))).toEqual(['pages-course'])
    expect(model.nodes.some(node => node.id === 'pages-client/index.ts')).toBe(true)
  })

  it('caps dense package graphs so the focused path remains readable', () => {
    const denseStage = {
      ...stage,
      nodes: Array.from({ length: 80 }, (_, index) => ({
        id: `pages-client/module-${index}.ts`,
        label: `module-${index}.ts`,
        scope: 'subpackage',
        subpackage: 'pages-client',
      })),
      links: [],
    }
    const model = createGraphViewModel(denseStage, { selectedGroup: 'pages-client', maxNodes: 12 })
    expect(model.nodes.length).toBeLessThanOrEqual(12)
  })

  it('refocuses the path around an explicitly selected node', () => {
    const model = createGraphViewModel(stage, { selectedGroup: 'pages-client', selectedNodeId: 'node_modules/swiper/index.js' })
    expect(model.nodes.map(node => node.id)).toEqual([
      'src/main.ts',
      'node_modules/swiper/index.js',
      'pages-client/index.ts',
    ])
  })
})
