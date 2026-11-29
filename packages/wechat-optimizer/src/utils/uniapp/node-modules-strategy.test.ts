import type { StrategyContext } from '../../type'
import { describe, expect, it } from 'vitest'
import { createStrategy } from './node-modules-package-strategy'
import { createNodeModulesRelocationPlan, normalizeNodeModulesStrategies, resolveNodeModulesStrategy } from './node-modules-strategy'

const context = {
  current: { nodeModulePackage: 'pkg' },
} as StrategyContext

describe('node-modules strategy resolution', () => {
  it('normalizes a single strategy and keeps the first matching strategy effective', () => {
    const first = createStrategy({ name: 'first', groups: [{ id: 'a', dependencies: ['pkg'], subpackage: 'pages-a' }] })
    const second = createStrategy({ name: 'second', groups: [{ id: 'b', dependencies: ['pkg'], subpackage: 'pages-b' }] })
    const result = resolveNodeModulesStrategy(normalizeNodeModulesStrategies([first, second]), {
      ...context,
      placement: { subpackages: ['pages-a'], isMainReferenced: false, hasMainComponent: false, hasNodeModuleComponent: false, isEntry: false },
      resolveSubpackageGroup: (_id, explicit) => explicit!,
    } as StrategyContext, new Set(['pages-a', 'pages-b']))

    expect(result).toMatchObject({ strategyName: 'first', result: { chunk: 'pages-a/common/vendor', conflicts: [{ strategyName: 'second', effective: false }] } })
  })

  it('requires an explicit move for a chunk-only strategy', () => {
    const placement = { chunk: 'pages-demo/common/vendor', subpackages: ['pages-demo'] }
    expect(createNodeModulesRelocationPlan(placement, 'pkg')).toBeUndefined()
    expect(createNodeModulesRelocationPlan(placement, 'pkg', true)).toMatchObject({
      packageNames: ['pkg'],
      mainCopy: 'keep',
    })
  })

  it('converts the public move options into a relocation plan', () => {
    expect(createNodeModulesRelocationPlan({
      subpackages: ['pages-demo'],
      move: { packages: ['@scope/a'], additionalPackages: ['@scope/b'], dependencies: 'static', mainCopy: 'keep' },
    }, '@scope/current')).toEqual({
      packageNames: ['@scope/a', '@scope/b'],
      subpackages: ['pages-demo'],
      dependencies: 'static',
      mainCopy: 'keep',
    })
  })
})
