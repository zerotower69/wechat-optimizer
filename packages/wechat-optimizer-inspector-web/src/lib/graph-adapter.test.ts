// src/lib/graph-adapter.test.ts
import type { GraphStageNode, GraphStageReport } from './graph-model'
import type { StrategyDecisionInput } from './node-decisions'
import { describe, expect, it } from 'vitest'
import {
  applyMovedVerification,
  canViewSource,
  classifyFileType,
  classifySource,
  createSemanticGraph,
  detectMovedIds,
  extensionOf,
  nodeRadius,
  primaryStatusTag,
} from './graph-adapter'

describe('canViewSource', () => {
  it('only exposes source actions for source-backed nodes', () => {
    expect(canViewSource({ source: 'source' })).toBe(true)
    expect(canViewSource({ source: 'npm' })).toBe(true)
    expect(canViewSource({ source: 'virtual' })).toBe(false)
    expect(canViewSource({ source: 'asset' })).toBe(false)
    expect(canViewSource({ source: 'chunk' })).toBe(false)
    expect(canViewSource({ source: 'unresolved' })).toBe(false)
  })
})

function makeNode(overrides: Partial<GraphStageNode> & { id: string }): GraphStageNode {
  return { ...overrides }
}

function makeReport(
  nodes: GraphStageNode[],
  links: Array<{ source: string, target: string }> = [],
  stage: GraphStageReport['stage'] = 'after',
): GraphStageReport {
  return { stage, nodes, links, diagnostics: [] }
}

describe('extensionOf', () => {
  it('prefers the explicit extension field and strips dots', () => {
    expect(extensionOf(makeNode({ id: 'a', extension: '.VUE' }))).toBe('vue')
  })

  it('parses the extension from the id and strips query strings', () => {
    expect(extensionOf(makeNode({ id: 'pages/index.vue?inline' }))).toBe('vue')
  })

  it('returns empty for extensionless ids', () => {
    expect(extensionOf(makeNode({ id: 'vendors~main' }))).toBe('')
  })
})

describe('classifySource', () => {
  it('classifies virtual modules', () => {
    expect(classifySource(makeNode({ id: '\0virtual:vue' }))).toBe('virtual')
    expect(classifySource(makeNode({ id: 'virtual:psy-sdk' }))).toBe('virtual')
  })

  it('classifies assets by extension', () => {
    expect(classifySource(makeNode({ id: 'static/logo.png' }))).toBe('asset')
    expect(classifySource(makeNode({ id: 'fonts/icon.ttf' }))).toBe('asset')
  })

  it('classifies npm modules by package name', () => {
    expect(classifySource(makeNode({ id: 'node_modules/vue/index.js', packageName: 'vue' }))).toBe('npm')
  })

  it('classifies extensionless chunk nodes', () => {
    expect(classifySource(makeNode({ id: 'vendors~main', chunk: 'vendors' }))).toBe('chunk')
  })

  it('classifies regular source files', () => {
    expect(classifySource(makeNode({ id: 'pages/index/index.vue' }))).toBe('source')
  })

  it('falls back to unresolved when nothing matches', () => {
    expect(classifySource(makeNode({ id: 'unknown' }))).toBe('unresolved')
  })
})

describe('createSemanticGraph unresolved details', () => {
  it('preserves the reason and message for unresolved nodes', () => {
    const graph = createSemanticGraph({
      report: makeReport([{ id: 'missing-component', unresolvedReason: 'easycom-unresolved', unresolvedMessage: '没有匹配到 easycom 组件' }]),
    })
    expect(graph.nodes[0]).toMatchObject({ source: 'unresolved', unresolvedReason: 'easycom-unresolved', unresolvedMessage: '没有匹配到 easycom 组件' })
  })
})

describe('classifyFileType', () => {
  it.each([
    ['pages/index.vue', 'vue'],
    ['src/store.ts', 'ts'],
    ['src/util.tsx', 'ts'],
    ['src/main.js', 'js'],
    ['src/helper.mjs', 'js'],
    ['manifest.json', 'json'],
    ['app.wxss', 'wxss'],
    ['theme.css', 'css'],
    ['pages/index.wxml', 'wxml'],
    ['static/logo.png', 'image'],
    ['static/font.woff2', 'font'],
    ['README', 'other'],
  ])('maps %s to %s', (id, expected) => {
    expect(classifyFileType(makeNode({ id }))).toBe(expected)
  })
})

describe('primaryStatusTag', () => {
  it('prefers CONFLICT over other tags', () => {
    expect(primaryStatusTag(['ENTRY', 'CONFLICT', 'MOVED'])).toBe('CONFLICT')
  })

  it('returns undefined without tags', () => {
    expect(primaryStatusTag([])).toBeUndefined()
  })
})

describe('nodeRadius', () => {
  it('grows with degree and caps at 26', () => {
    expect(nodeRadius(0, 0)).toBe(15)
    expect(nodeRadius(3, 2)).toBe(20)
    expect(nodeRadius(10, 10)).toBe(26)
  })
})

describe('detectMovedIds', () => {
  it('marks nodes whose ownership changed between before and current', () => {
    const before = makeReport([makeNode({ id: 'pages/a.vue', subpackage: 'pagesA' })], [], 'before')
    const after = makeReport([makeNode({ id: 'pages/a.vue', subpackage: 'pagesB' })])
    expect(detectMovedIds(before, after)).toEqual(new Set(['pages/a.vue']))
  })

  it('ignores nodes with identical ownership', () => {
    const before = makeReport([makeNode({ id: 'pages/a.vue', subpackage: 'pagesA' })], [], 'before')
    const after = makeReport([makeNode({ id: 'pages/a.vue', subpackage: 'pagesA' })])
    expect(detectMovedIds(before, after)).toEqual(new Set())
  })

  it('ignores nodes missing from the before report and tolerates query suffixes', () => {
    const before = makeReport([makeNode({ id: 'pages/a.vue', subpackage: 'pagesA' })], [], 'before')
    const after = makeReport([
      makeNode({ id: 'pages/a.vue?inline', subpackage: 'pagesB' }),
      makeNode({ id: 'pages/new.vue', subpackage: 'pagesB' }),
    ])
    expect(detectMovedIds(before, after)).toEqual(new Set(['pages/a.vue?inline']))
  })

  it('returns empty without a before report', () => {
    expect(detectMovedIds(undefined, makeReport([makeNode({ id: 'a.vue' })]))).toEqual(new Set())
  })
})

describe('createSemanticGraph', () => {
  const decisions: StrategyDecisionInput[] = [
    { id: 'pages/conflict.vue', status: 'conflict', strategyName: 'move' },
    { id: 'pages/kept.vue', status: 'retained', strategyName: 'keep' },
    { id: 'pages/skip.vue', status: 'skipped', strategyName: 'skip' },
  ]

  it('builds nodes with degrees, source tags and deduplicated edges', () => {
    const report = makeReport(
      [
        makeNode({ id: 'app.vue', isEntry: true }),
        makeNode({ id: 'pages/a.vue', subpackage: 'pagesA' }),
        makeNode({ id: 'node_modules/vue/index.js', packageName: 'vue' }),
      ],
      [
        { source: 'app.vue', target: 'pages/a.vue' },
        { source: 'app.vue', target: 'pages/a.vue' },
        { source: 'pages/a.vue', target: 'node_modules/vue/index.js' },
        { source: 'ghost.vue', target: 'app.vue' },
      ],
    )
    const graph = createSemanticGraph({ report, decisions })
    expect(graph.nodes).toHaveLength(3)
    expect(graph.edges).toHaveLength(2)
    const entry = graph.nodeIndex.get('app.vue')!
    expect(entry.outDegree).toBe(2)
    expect(entry.inDegree).toBe(0)
    expect(entry.sourceTags).toEqual(['SOURCE'])
    expect(entry.statusTags).toContain('ENTRY')
    expect(graph.nodeIndex.get('node_modules/vue/index.js')!.sourceTags).toEqual(['NPM'])
  })

  it('marks DUPLICATE when one package spans multiple scopes', () => {
    const report = makeReport([
      makeNode({ id: 'node_modules/dayjs/a.js', packageName: 'dayjs', subpackage: 'pagesA' }),
      makeNode({ id: 'node_modules/dayjs/b.js', packageName: 'dayjs', subpackage: 'pagesB' }),
    ])
    const graph = createSemanticGraph({ report })
    expect(graph.nodes.every(node => node.statusTags.includes('DUPLICATE'))).toBe(true)
  })

  it('maps decision statuses to CONFLICT / RETAINED / SKIPPED tags', () => {
    const report = makeReport([
      makeNode({ id: 'pages/conflict.vue' }),
      makeNode({ id: 'pages/kept.vue' }),
      makeNode({ id: 'pages/skip.vue' }),
    ])
    const graph = createSemanticGraph({ report, decisions })
    expect(graph.nodeIndex.get('pages/conflict.vue')!.statusTags).toContain('CONFLICT')
    expect(graph.nodeIndex.get('pages/kept.vue')!.statusTags).toContain('RETAINED')
    expect(graph.nodeIndex.get('pages/skip.vue')!.statusTags).toContain('SKIPPED')
  })

  it('marks MOVED from the before report', () => {
    const before = makeReport([makeNode({ id: 'pages/a.vue', subpackage: 'pagesA' })], [], 'before')
    const report = makeReport([makeNode({ id: 'pages/a.vue', subpackage: 'pagesB' })])
    const graph = createSemanticGraph({ report, beforeReport: before })
    expect(graph.nodeIndex.get('pages/a.vue')!.statusTags).toContain('MOVED')
  })
})

describe('applyMovedVerification', () => {
  it('drops MOVED tags rejected by the mapping bridge and keeps verified ones', async () => {
    const before = makeReport([
      makeNode({ id: 'pages/a.vue', subpackage: 'pagesA' }),
      makeNode({ id: 'pages/b.vue', subpackage: 'pagesA' }),
    ], [], 'before')
    const report = makeReport([
      makeNode({ id: 'pages/a.vue', subpackage: 'pagesB' }),
      makeNode({ id: 'pages/b.vue', subpackage: 'pagesB' }),
    ])
    const graph = createSemanticGraph({ report, beforeReport: before })
    const verified = await applyMovedVerification(graph, nodeId => nodeId === 'pages/a.vue')
    expect(verified.nodeIndex.get('pages/a.vue')!.statusTags).toContain('MOVED')
    expect(verified.nodeIndex.get('pages/b.vue')!.statusTags).not.toContain('MOVED')
  })

  it('returns the same graph when nothing is marked MOVED', async () => {
    const graph = createSemanticGraph({ report: makeReport([makeNode({ id: 'a.vue' })]) })
    expect(await applyMovedVerification(graph, () => false)).toBe(graph)
  })
})
