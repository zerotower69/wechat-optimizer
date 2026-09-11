import { describe, expect, it } from 'vitest'
import { resolveOptimizerPluginOptions } from './analysis-model'

describe('optimizer plugin options', () => {
  it('uses plugin defaults and resolves output from compiler context', () => {
    expect(resolveOptimizerPluginOptions({}, {}, '/tmp/example')).toEqual({
      mode: 'analyze',
      outputDir: '/tmp/example/mini-program-optimizer',
      emitArtifacts: false,
      failOnConflict: false,
    })
  })

  it('gives environment variables precedence over plugin options', () => {
    expect(resolveOptimizerPluginOptions({ mode: 'analyze', emitArtifacts: false }, {
      WECHAT_OPTIMIZER_MODE: 'optimize',
      WECHAT_OPTIMIZER_OUTPUT_DIR: 'node_modules/mini-program-optimizer',
      WECHAT_OPTIMIZER_EMIT_ARTIFACTS: 'true',
      WECHAT_OPTIMIZER_FAIL_ON_CONFLICT: 'true',
    }, '/tmp/example')).toEqual({
      mode: 'optimize',
      outputDir: '/tmp/example/node_modules/mini-program-optimizer',
      emitArtifacts: true,
      failOnConflict: true,
    })
  })

  it('rejects invalid environment values', () => {
    expect(() => resolveOptimizerPluginOptions({}, { WECHAT_OPTIMIZER_MODE: 'automatic' }, '/tmp/example')).toThrow(/WECHAT_OPTIMIZER_MODE/)
    expect(() => resolveOptimizerPluginOptions({}, { WECHAT_OPTIMIZER_EMIT_ARTIFACTS: 'yes' }, '/tmp/example')).toThrow(/WECHAT_OPTIMIZER_EMIT_ARTIFACTS/)
  })
})
