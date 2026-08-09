import type { StrategyContext } from '../../type'
import { describe, expect, it } from 'vitest'
import { createStrategy } from './node-modules-package-strategy'

function createContext(packageName: string, subpackages: string[], resolveSubpackageGroup?: StrategyContext['resolveSubpackageGroup']): StrategyContext {
  const current = {
    id: `node_modules/${packageName}/index.js`,
    normalizedId: `node_modules/${packageName}/index.js`,
    scope: 'node-modules' as const,
    nodeModulePackage: packageName,
    isVirtual: false,
    isEntry: false,
    importers: [],
    importedIds: [],
    dynamicallyImportedIds: [],
  }
  return {
    id: current.id,
    filename: current.normalizedId,
    normalizedId: current.normalizedId,
    moduleInfo: { id: current.id, meta: {}, importers: [], importedIds: [], importedIdResolutions: [], dynamicImporters: [], dynamicallyImportedIds: [], dynamicallyImportedIdResolutions: [] },
    current,
    graph: {} as StrategyContext['graph'],
    packageManager: { name: 'pnpm', source: 'lockfile', rootDir: '/project', evidence: ['pnpm-lock.yaml'] },
    importers: [current.id],
    groups: { subpackages: new Set(subpackages), main: [], nodeModules: [current], nodeModulePackages: new Map([[packageName, [current]]]), nodeModuleGroups: [{ packageName, modules: [current] }], mainComponents: new Set(), nodeModulesComponents: new Set(), isEntry: false },
    placement: { subpackages, isMainReferenced: false, hasMainComponent: false, hasNodeModuleComponent: false, isEntry: false },
    resolveSubpackageGroup,
    getNode: () => current,
    getDependencyGraph: () => [],
  }
}

describe('createStrategy', () => {
  it('places multiple dependencies into one declared subpackage', () => {
    const strategy = createStrategy({ name: 'decoration', groups: [{ id: 'decoration', dependencies: ['@scope/a', '@scope/b'], subpackage: 'pages-decoration', move: { dependencies: 'static', mainCopy: 'removeIfUnused' } }] })
    expect(strategy.resolve(createContext('@scope/a', ['pages-decoration']))).toMatchObject({
      chunk: 'pages-decoration/common/vendor',
      group: 'decoration',
      subpackages: ['pages-decoration'],
      move: { dependencies: 'static', mainCopy: 'removeIfUnused' },
    })
  })

  it('creates a subpackage root from the group id when omitted', () => {
    const strategy = createStrategy({ groups: [{ id: 'client', dependencies: ['@scope/client'] }] })
    expect(strategy.resolve(createContext('@scope/client', ['pages-client']))).toMatchObject({ chunk: 'pages-client/common/vendor' })
  })

  it('falls back safely when one dependency belongs to ambiguous groups', () => {
    const strategy = createStrategy({ groups: [{ id: 'a', dependencies: ['@scope/shared'] }, { id: 'b', dependencies: ['@scope/shared'] }] })
    expect(strategy.resolve(createContext('@scope/shared', []))).toMatchObject({ chunk: 'common/vendor', conflict: { type: 'ambiguous-package-group' } })
  })
})
