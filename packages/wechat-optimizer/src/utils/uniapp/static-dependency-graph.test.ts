import { describe, expect, it } from 'vitest'
import { createStaticDependencyGraph, getNodeModulePackage, toSourceDependencyGraph } from './static-dependency-graph'
import { virtualComponentPath } from './virtual'

describe('staticDependencyGraph', () => {
  it('extracts the package name from nested pnpm node_modules paths', () => {
    expect(getNodeModulePackage('/repo/node_modules/.pnpm/pkg@1/node_modules/@scope/pkg/dist/index.js')).toBe('@scope/pkg')
    expect(getNodeModulePackage('node_modules/vue/index.js')).toBe('vue')
  })

  it('caches importer closures and separates node-modules', () => {
    const modules = new Map([
      ['src/main.ts', {
        isEntry: true,
        importers: [],
        importedIds: ['src/sub.ts'],
        dynamicallyImportedIds: ['src/lazy.ts'],
      }],
      ['src/sub.ts', {
        isEntry: false,
        importers: ['src/main.ts'],
        importedIds: ['node_modules/example/index.js'],
        dynamicallyImportedIds: [],
      }],
      ['node_modules/example/index.js', {
        isEntry: false,
        importers: ['src/sub.ts'],
        importedIds: [],
        dynamicallyImportedIds: [],
      }],
      ['src/lazy.ts', {
        isEntry: false,
        importers: [],
        importedIds: [],
        dynamicallyImportedIds: [],
      }],
    ])

    let moduleInfoCalls = 0
    const graph = createStaticDependencyGraph({
      getModuleIds: () => modules.keys(),
      getModuleInfo: (id: string) => {
        moduleInfoCalls++
        return modules.get(id)
      },
    }, {
      normalizeId: id => id,
      classify: (id, normalizedId) => normalizedId.includes('node_modules')
        ? { scope: 'node-modules', nodeModulePackage: getNodeModulePackage(normalizedId), isVirtual: false }
        : id.includes('/sub')
          ? { scope: 'subpackage', subpackageRoot: 'sub/', isVirtual: false }
          : { scope: 'main', isVirtual: false },
    })

    const first = graph.getDependencyGraph('node_modules/example/index.js')
    const callsAfterFirstLookup = moduleInfoCalls
    const second = graph.getDependencyGraph('node_modules/example/index.js')

    expect(new Set(first)).toEqual(new Set([
      'node_modules/example/index.js',
      'src/sub.ts',
      'src/main.ts',
    ]))
    expect(second).toBe(first)
    expect(moduleInfoCalls).toBe(callsAfterFirstLookup)
    expect(graph.getImporterGraphCacheSize()).toBe(1)
    const staticDependencies = graph.getStaticDependencyClosure('src/main.ts')
    expect(new Set(staticDependencies)).toEqual(new Set([
      'src/main.ts',
      'src/sub.ts',
      'node_modules/example/index.js',
    ]))
    expect(staticDependencies).not.toContain('src/lazy.ts')
    expect(graph.getStaticDependencyClosure('src/main.ts')).toBe(staticDependencies)
    expect(graph.getStaticDependencyGraphCacheSize()).toBe(1)
    expect([...graph.getNodeModules()]).toEqual(['node_modules/example/index.js'])
    expect(graph.getPackageManager()).toEqual({
      name: 'unknown',
      source: 'unknown',
      rootDir: '',
      evidence: [],
    })
    const rawSnapshot = graph.toSnapshot()
    const coreSnapshot = graph.toSnapshot('plan', {
      'node_modules/example/index.js': {
        chunk: 'pages-example/common/vendor',
        strategyName: 'example',
      },
    })

    expect(rawSnapshot.nodeModulePackages).toEqual({
      example: ['node_modules/example/index.js'],
    })
    expect(rawSnapshot).toMatchObject({
      schemaVersion: 1,
      stage: 'before',
    })
    expect(rawSnapshot.links).toEqual([
      { source: 'src/main.ts', target: 'src/sub.ts', type: 'static' },
      { source: 'src/main.ts', target: 'src/lazy.ts', type: 'dynamic' },
      { source: 'src/sub.ts', target: 'node_modules/example/index.js', type: 'static' },
    ])
    expect(coreSnapshot).toMatchObject({
      schemaVersion: 1,
      stage: 'plan',
      placements: {
        'node_modules/example/index.js': {
          chunk: 'pages-example/common/vendor',
          strategyName: 'example',
        },
      },
    })
  })

  it('projects virtual modules to stable source metadata', () => {
    const virtualId = virtualComponentPath('components/x-button/x-button.vue')
    const graph = createStaticDependencyGraph({
      getModuleIds: () => [virtualId],
      getModuleInfo: () => ({ isEntry: true, importers: [], importedIds: [], dynamicallyImportedIds: [] }),
    }, {
      normalizeId: id => id,
      classify: () => ({ scope: 'main', isVirtual: true, virtualType: 'component' }),
    })
    const source = toSourceDependencyGraph(graph.toSnapshot())
    expect(source.nodes[0]).toMatchObject({
      kind: 'component',
      name: 'components/x-button/x-button.vue',
      metadata: { virtualProtocol: 'uniapp-legacy', independent: false },
    })
  })

  it('projects virtual module parse failures with an explicit unresolved reason', () => {
    const graph = createStaticDependencyGraph({
      getModuleIds: () => ['uniComponent://'],
      getModuleInfo: () => ({ isEntry: false, importers: [], importedIds: [], dynamicallyImportedIds: [] }),
    }, {
      normalizeId: id => id,
      classify: () => ({ scope: 'main', isVirtual: true, virtualType: 'component' }),
    })
    const source = toSourceDependencyGraph(graph.toSnapshot())
    expect(source.nodes[0]).toMatchObject({
      unresolvedReason: 'virtual-module-payload-invalid',
      unresolvedMessage: expect.stringContaining('Unable to parse uni-app virtual module'),
    })
    expect(source.diagnostics).toHaveLength(1)
  })
})
