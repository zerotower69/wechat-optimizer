import type { VisualizationLink, VisualizationNode, VisualizationStage } from './report'
import { describe, expect, it } from 'vitest'

import { buildModuleIndex } from './module-index'

function createNode(id: string, label = id, overrides: Partial<VisualizationNode> = {}): VisualizationNode {
  return {
    id,
    label,
    stage: 'before',
    scope: 'app',
    ...overrides,
  }
}

function createStage(nodes: VisualizationNode[], links: VisualizationLink[]): VisualizationStage {
  return {
    stage: 'before',
    nodes,
    links,
    diagnostics: [],
    summary: {
      nodes: nodes.length,
      links: links.length,
      packages: 0,
      subpackages: 0,
      duplicatePackages: 0,
    },
  }
}

describe('buildModuleIndex', () => {
  it('builds a package and group hierarchy for real modules', () => {
    const index = buildModuleIndex(createStage([
      createNode('src/pages/home.ts', 'home', { subpackage: undefined }),
      createNode('pages-client/components/card.ts', 'card', { subpackage: 'pages-client' }),
      createNode('node_modules/@scope/ui/index.js', 'ui', {
        packageName: '@scope/ui',
        subpackage: 'pages-client',
      }),
    ], []))

    expect(index.packages.main.groups.src.modules.map(({ id }) => id)).toEqual([
      'src/pages/home.ts',
    ])
    expect(index.packages['pages-client'].groups.components.modules.map(({ id }) => id)).toEqual([
      'pages-client/components/card.ts',
    ])
    expect(index.packages['pages-client'].groups['@scope/ui'].modules.map(({ id }) => id)).toEqual([
      'node_modules/@scope/ui/index.js',
    ])
    expect(index.inboundByModule).toEqual({
      'src/pages/home.ts': [],
      'pages-client/components/card.ts': [],
      'node_modules/@scope/ui/index.js': [],
    })
    expect(index.outboundByModule).toEqual({
      'src/pages/home.ts': [],
      'pages-client/components/card.ts': [],
      'node_modules/@scope/ui/index.js': [],
    })
    expect(index.modulesById['src/pages/home.ts']).toMatchObject({ relationCount: 0, sourceNodeId: 'src/pages/home.ts' })
  })

  it('indexes inbound, outbound, and bidirectional cross-package relations', () => {
    const index = buildModuleIndex(createStage([
      createNode('src/pages/home.ts', 'home'),
      createNode('pages-client/components/card.ts', 'card', { subpackage: 'pages-client' }),
      createNode('node_modules/vue/index.js', 'vue', { packageName: 'vue' }),
    ], [
      {
        source: 'src/pages/home.ts',
        target: 'pages-client/components/card.ts',
        request: './components/card',
      },
      {
        source: 'pages-client/components/card.ts',
        target: 'src/pages/home.ts',
        type: 'runtime',
        referenceType: 'import',
        request: '../pages/home',
      },
      {
        source: 'pages-client/components/card.ts',
        target: 'node_modules/vue/index.js',
        type: 'runtime',
        referenceType: 'import',
        request: 'vue',
      },
    ]))

    expect(index.outboundByModule['src/pages/home.ts'].map(({ key }) => key)).toEqual([
      'static:unknown:src/pages/home.ts->pages-client/components/card.ts:./components/card',
    ])
    expect(index.outboundByModule['pages-client/components/card.ts'].map(({ key }) => key)).toEqual([
      'runtime:import:pages-client/components/card.ts->src/pages/home.ts:../pages/home',
      'runtime:import:pages-client/components/card.ts->node_modules/vue/index.js:vue',
    ])
    expect(index.inboundByModule['pages-client/components/card.ts'].map(({ key }) => key)).toEqual([
      'static:unknown:src/pages/home.ts->pages-client/components/card.ts:./components/card',
    ])
    expect(index.inboundByModule['src/pages/home.ts'].map(({ key }) => key)).toEqual([
      'runtime:import:pages-client/components/card.ts->src/pages/home.ts:../pages/home',
    ])
    expect(index.crossPackageRelations['main->pages-client'].map(({ key }) => key)).toEqual([
      'static:unknown:src/pages/home.ts->pages-client/components/card.ts:./components/card',
    ])
    expect(index.crossPackageRelations['pages-client->main'].map(({ key }) => key)).toEqual([
      'runtime:import:pages-client/components/card.ts->src/pages/home.ts:../pages/home',
      'runtime:import:pages-client/components/card.ts->node_modules/vue/index.js:vue',
    ])
    expect(index.unresolvedRelations).toEqual([])
    expect(index.modulesById['src/pages/home.ts'].relationCount).toBe(2)
    expect(index.modulesById['pages-client/components/card.ts'].relationCount).toBe(3)
    expect(index.modulesById['node_modules/vue/index.js'].relationCount).toBe(1)
  })

  it('uses main as the fallback package for unresolved endpoints', () => {
    const index = buildModuleIndex(createStage([
      createNode('pages-client/components/card.ts', 'card', { subpackage: 'pages-client' }),
    ], [
      {
        source: 'missing-source.ts',
        target: 'pages-client/components/card.ts',
        request: './card',
      },
      {
        source: 'pages-client/components/card.ts',
        target: 'missing-target.ts',
        request: './missing',
      },
      {
        source: 'missing-source.ts',
        target: 'missing-target.ts',
        request: './both-missing',
      },
    ]))

    expect(index.unresolvedRelations.map(({ key }) => key)).toEqual([
      'static:unknown:missing-source.ts->pages-client/components/card.ts:./card',
      'static:unknown:pages-client/components/card.ts->missing-target.ts:./missing',
      'static:unknown:missing-source.ts->missing-target.ts:./both-missing',
    ])
    expect(index.unresolvedRelations.map(({ sourcePackage, targetPackage }) => ({ sourcePackage, targetPackage }))).toEqual([
      { sourcePackage: 'main', targetPackage: 'pages-client' },
      { sourcePackage: 'pages-client', targetPackage: 'main' },
      { sourcePackage: 'main', targetPackage: 'main' },
    ])
    expect(index.unresolvedRelations[0]).toMatchObject({
      unresolvedReason: 'not-in-report',
      unresolvedMessage: expect.stringContaining('当前阶段报告'),
    })
    expect(index.crossPackageRelations['main->pages-client'].map(({ key }) => key)).toEqual([
      'static:unknown:missing-source.ts->pages-client/components/card.ts:./card',
    ])
    expect(index.crossPackageRelations['pages-client->main'].map(({ key }) => key)).toEqual([
      'static:unknown:pages-client/components/card.ts->missing-target.ts:./missing',
    ])
    expect(index.outboundByModule['pages-client/components/card.ts'].map(({ key }) => key)).toEqual([
      'static:unknown:pages-client/components/card.ts->missing-target.ts:./missing',
    ])
    expect(index.inboundByModule['pages-client/components/card.ts'].map(({ key }) => key)).toEqual([
      'static:unknown:missing-source.ts->pages-client/components/card.ts:./card',
    ])
  })

  it('keeps the complete index JSON serializable', () => {
    const index = buildModuleIndex(createStage([
      createNode('src/index.ts', 'index'),
      createNode('pages-client/index.ts', 'client index', { subpackage: 'pages-client' }),
    ], [
      {
        source: 'src/index.ts',
        target: 'pages-client/index.ts',
        referenceType: 'import',
        request: './pages-client',
      },
      {
        source: 'pages-client/index.ts',
        target: 'missing.ts',
        referenceType: 'require',
        request: './missing',
      },
    ]))

    expect(JSON.parse(JSON.stringify(index))).toEqual(index)
  })
})
