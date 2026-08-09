import { describe, expect, it } from 'vitest'
import { createExperimentalReplicationPolicy, createMainSharedMatcher, isSubpackageVendorChunk } from './optimization-policy'

describe('optimization policies', () => {
  it('matches explicit main-package source modules and dependencies', () => {
    const mainPackage = createMainSharedMatcher({ modules: ['hooks/useShopStatus.ts'], dependencies: ['@scope/shared-runtime'] })
    expect(mainPackage.matchesModule('src/hooks/useShopStatus.ts')).toBe(true)
    expect(mainPackage.matchesPackage('@scope/shared-runtime')).toBe(true)
    expect(mainPackage.matchesPackage('@scope/feature')).toBe(false)
  })

  it('keeps the main copy only for explicitly listed experimental dependencies', () => {
    const disabled = createExperimentalReplicationPolicy({})
    const enabled = createExperimentalReplicationPolicy({ copyToSubpackages: ['@scope/feature'] })
    expect(disabled.resolveMainCopy('@scope/feature', 'removeIfUnused')).toBe('removeIfUnused')
    expect(enabled.resolveMainCopy('@scope/feature', 'removeIfUnused')).toBe('keep')
    expect(enabled.resolveMainCopy('@scope/other', 'keep')).toBe('keep')
  })

  it('identifies only known subpackage vendor chunks', () => {
    expect(isSubpackageVendorChunk('pages-client/common/vendor', ['pages-client/'])).toBe(true)
    expect(isSubpackageVendorChunk('common/vendor', ['pages-client/'])).toBe(false)
  })
})
