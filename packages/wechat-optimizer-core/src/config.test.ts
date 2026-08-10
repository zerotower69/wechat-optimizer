import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createOptimizationControl, defineInspectorConfig, loadInspectorConfig, resolveAnalysisConfig } from './config'

const fixtures: string[] = []

function createFixture(files: Record<string, string>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-optimizer-config-'))
  fixtures.push(root)
  for (const [filename, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(root, filename), content)
  }
  return root
}

afterEach(() => {
  for (const fixture of fixtures.splice(0)) fs.rmSync(fixture, { recursive: true, force: true })
})

describe('inspector config', () => {
  it('loads inspector.config and preserves existing optimizer option names', () => {
    const root = createFixture({
      'inspector.config.mjs': `export default { optimizer: { dependencies: { strategy: [{ name: 'decoration' }] }, mainPackage: { dependencies: ['@scope/shared'] } } }`,
    })

    const loaded = loadInspectorConfig({ root })

    expect(loaded.source).toBe('inspector.config.mjs')
    expect(loaded.config.optimizer.dependencies?.strategy).toHaveLength(1)
    expect(loaded.config.optimizer.mainPackage?.dependencies).toEqual(['@scope/shared'])
  })

  it('reports missing and conflicting config files without silently selecting one', () => {
    const missingRoot = createFixture({})
    expect(loadInspectorConfig({ root: missingRoot }).diagnostics[0]).toMatchObject({ code: 'config-missing' })

    const conflictRoot = createFixture({
      'inspector.config.mjs': 'export default {}',
      'inspector.config.js': 'export default {}',
    })
    expect(() => loadInspectorConfig({ root: conflictRoot })).toThrow(/multiple inspector config files/i)
  })

  it('unwraps default exports and does not leak module namespace keys', () => {
    const root = createFixture({
      'inspector.config.mjs': `const config = { optimizer: { chunkPriority: 'optimizer' }, bridge: { allowOpen: false } }; export default config`,
    })

    const loaded = loadInspectorConfig({ root })

    expect(loaded.diagnostics).toEqual([])
    expect(Object.keys(loaded.config)).not.toContain('default')
    expect(loaded.config.optimizer.chunkPriority).toBe('optimizer')
    expect(loaded.config.bridge).toEqual({ allowOpen: false })
  })

  it('keeps legacy optimizer options as a compatibility fallback', () => {
    expect(createOptimizationControl({ dependencies: {} }).usesLegacyOptions).toBe(true)
    expect(createOptimizationControl({ enabled: false, dependencies: {} }).enabled).toBe(false)
  })

  it('returns the original object from defineInspectorConfig', () => {
    const config = defineInspectorConfig({ optimizer: { logger: false } })
    expect(config.optimizer.logger).toBe(false)
  })

  it('tracks config sources and keeps mutation flags explicit', () => {
    const root = createFixture({})
    const loaded = loadInspectorConfig({ root })
    const resolved = resolveAnalysisConfig({
      config: loaded.config,
      configSource: loaded.source,
      defaults: {
        baseline: { executable: 'pnpm', args: ['build'], shell: false, outputDirectory: 'dist/base' },
        optimized: { executable: 'pnpm', args: ['build:optimized'], shell: false, outputDirectory: 'dist/opt' },
      },
      overrides: { mcp: { allowMutations: true } },
    })

    expect(resolved.settings.mcp).toEqual({ allowMutations: true, allowGitMutations: false })
    expect(resolved.sources['baseline.executable']).toMatchObject({ source: 'default' })
    expect(resolved.sources['mcp.allowMutations']).toMatchObject({ source: 'override' })
    expect(resolved.sources['mcp.allowGitMutations']).toMatchObject({ source: 'default' })
  })
})
