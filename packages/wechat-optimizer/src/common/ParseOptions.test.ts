import { describe, expect, it } from 'vitest'
import { ParseOptions } from './ParseOptions'

describe('parseOptions', () => {
  it('keeps boolean logger compatibility for every feature', () => {
    expect(new ParseOptions({ logger: true }).logger).toEqual({
      packageSplit: true,
      asyncImport: true,
      asyncComponent: true,
    })
    expect(new ParseOptions({ logger: false }).logger).toEqual({
      packageSplit: false,
      asyncImport: false,
      asyncComponent: false,
    })
  })

  it('uses quiet debug logging with summaries enabled by default', () => {
    expect(new ParseOptions({}).loggerOptions).toEqual({ debug: [], summary: true })
    expect(new ParseOptions({ logger: { debug: ['moved'], summary: false } }).loggerOptions)
      .toEqual({ debug: ['moved'], summary: false })
  })

  it('resolves the public optimizer configuration names', () => {
    const strategy = { resolve: () => 'pages-client/common/vendor' }
    const parse = new ParseOptions({
      features: { asyncImport: false },
      mainPackage: { modules: ['hooks/useBindPhoneGuide.ts'], dependencies: ['@scope/shared'] },
      dependencies: { strategy, exclude: ['@scope/excluded'], shared: ['@scope/shared'] },
      experimental: { copyToSubpackages: ['@scope/feature'] },
      report: { graph: { before: true, plan: true, after: true }, decisions: true },
    })

    expect(parse.features).toEqual({ packageSplit: true, asyncImport: false, asyncComponent: true })
    expect(parse.optimizer.dependencies.strategy).toBe(strategy)
    expect(parse.optimizer.mainPackage).toEqual({ modules: ['hooks/useBindPhoneGuide.ts'], dependencies: ['@scope/shared'] })
    expect(parse.optimizer.experimental.copyToSubpackages).toEqual(['@scope/feature'])
    expect(parse.optimizer.report.graph).toEqual({ source: false, before: true, plan: true, after: true, artifact: false })
  })

  it('enables every graph output with the boolean shorthand', () => {
    expect(new ParseOptions({ report: { graph: true } }).optimizer.report.graph)
      .toEqual({ source: true, before: true, plan: true, after: true, artifact: true })
  })

  it('keeps legacy feature switches as a fallback', () => {
    expect(new ParseOptions({
      enable: {
        'optimization': false,
        'async-import': false,
        'async-component': true,
      },
    }).features).toEqual({
      packageSplit: false,
      asyncImport: false,
      asyncComponent: true,
    })

    expect(new ParseOptions({
      enable: { optimization: false },
      features: { packageSplit: true },
    }).features.packageSplit).toBe(true)
  })
})
