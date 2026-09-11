import type { WebpackCompilationLike, WebpackCompilerLike } from './index'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveOptimizerPluginOptions } from '@kaitow/wechat-optimizer-core'
import { describe, expect, it, vi } from 'vitest'
import { collectWebpack4SourceGraph, collectWebpack5SourceGraph } from './index'
import { OptimizerPlugin as OptimizerPlugin4 } from './webpack4'
import { OptimizerPlugin as OptimizerPlugin5 } from './webpack5'

describe('webpack graph adapters', () => {
  it('collects webpack 4 module dependencies', () => {
    const target = { resource: '/project/src/target.js' }
    const source = { resource: '/project/src/source.js', dependencies: [{ module: target }] }
    expect(collectWebpack4SourceGraph({ modules: [source, target] }).relations).toEqual([
      expect.objectContaining({ sourceId: source.resource, targetId: target.resource }),
    ])
  })

  it('collects webpack 5 outgoing connections', () => {
    const target = { resource: '/project/src/target.js' }
    const source = { resource: '/project/src/source.js' }
    const graph = collectWebpack5SourceGraph({
      modules: [source, target],
      moduleGraph: { getOutgoingConnections: module => module === source ? [{ module: target }] : [] },
    })
    expect(graph.relations).toEqual([expect.objectContaining({ sourceId: source.resource, targetId: target.resource })])
  })

  it('resolves each module identifier once and removes duplicate object references', () => {
    const sourceIdentifier = vi.fn(() => '/project/src/source.js')
    const targetIdentifier = vi.fn(() => '/project/src/target.js')
    const target = { identifier: targetIdentifier }
    const source = { identifier: sourceIdentifier, dependencies: [{ module: target }, { module: target }] }

    const graph = collectWebpack4SourceGraph({ modules: [source, source, target] })

    expect(graph.nodes).toHaveLength(2)
    expect(graph.relations).toHaveLength(1)
    expect(sourceIdentifier).toHaveBeenCalledTimes(1)
    expect(targetIdentifier).toHaveBeenCalledTimes(1)
  })
})

describe('optimizerPlugin entries', () => {
  it('writes analysis.json and updates gitignore for webpack 5', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wechat-optimizer-webpack-'))
    let emitHandler: ((compilation: WebpackCompilationLike, callback: (error?: Error) => void) => void) | undefined
    const compiler: WebpackCompilerLike = {
      context: root,
      webpack: { version: '5.99.0' },
      hooks: { emit: { tapAsync: (_name, handler) => { emitHandler = handler } } },
    }
    new OptimizerPlugin5().apply(compiler)
    await new Promise<void>((resolve, reject) => emitHandler?.({ assets: { 'app.js': { source: () => 'console.log(1)' } }, modules: [] }, error => error ? reject(error) : resolve()))
    const report = JSON.parse(fs.readFileSync(path.join(root, 'mini-program-optimizer', 'analysis.json'), 'utf8'))
    expect(report.buildImpact).toMatchObject({ measurement: 'preview', baselineFileCount: 1 })
    expect(fs.readFileSync(path.join(root, '.gitignore'), 'utf8')).toContain('/mini-program-optimizer/')
    expect(JSON.parse(fs.readFileSync(path.join(root, 'node_modules/.cache/zero-wechat-optimizer/dependency-graph.before.json'), 'utf8'))).toMatchObject({ stage: 'before' })
  })

  it('rejects a mismatched webpack entry', () => {
    const compiler: WebpackCompilerLike = { webpack: { version: '5.99.0' }, hooks: { emit: { tapAsync() {} } } }
    expect(() => new OptimizerPlugin4().apply(compiler)).toThrow(/webpack4 entry/)
  })

  it('registers only once when the same plugin is applied repeatedly', () => {
    const tapAsync = vi.fn()
    const compiler: WebpackCompilerLike = { webpack: { version: '5.99.0' }, hooks: { emit: { tapAsync } } }
    const plugin = new OptimizerPlugin5()

    plugin.apply(compiler)
    plugin.apply(compiler)

    expect(tapAsync).toHaveBeenCalledTimes(1)
  })

  it('reuses the graph for repeated emit handling of one compilation', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wechat-optimizer-webpack-cache-'))
    const graphs: unknown[] = []
    let emitHandler: ((compilation: WebpackCompilationLike, callback: (error?: Error) => void) => void) | undefined
    const compiler: WebpackCompilerLike = {
      context: root,
      webpack: { version: '5.99.0' },
      hooks: { emit: { tapAsync: (_name, handler) => { emitHandler = handler } } },
    }
    new OptimizerPlugin5({ analyze: ({ sourceGraph }) => {
      graphs.push(sourceGraph)
      return { sourceGraph }
    } }).apply(compiler)
    const compilation: WebpackCompilationLike = { modules: [] }

    await runEmit(emitHandler, compilation)
    await runEmit(emitHandler, compilation)

    expect(graphs[0]).toBe(graphs[1])
  })

  it('uses environment variables before plugin options', () => {
    expect(resolveOptimizerPluginOptions({ mode: 'analyze' }, { WECHAT_OPTIMIZER_MODE: 'optimize' }, '/project')).toMatchObject({ mode: 'optimize' })
  })

  it('normalizes legacy uni-app webpack4 loaders before compilation', () => {
    const tapAsync = vi.fn()
    const compiler: WebpackCompilerLike = {
      version: '4.46.0',
      options: {
        module: {
          rules: [
            {
              oneOf: [{
                use: [{
                  loader: '/project/node_modules/@dcloudio/vue-cli-plugin-uni/packages/sass-loader/dist/cjs.js',
                  options: { additionalData: '@import "@/uni.scss";' },
                }],
              }],
            },
            {
              enforce: 'pre',
              use: [{ loader: '/project/node_modules/eslint-loader/index.js' }],
            } as never,
          ],
        },
      },
      hooks: { emit: { tapAsync } },
    }

    new OptimizerPlugin4().apply(compiler)

    const rules = compiler.options?.module?.rules ?? []
    const sassUse = rules[0]?.oneOf?.[0]?.use
    const sassLoader = Array.isArray(sassUse) ? sassUse[0] : sassUse
    expect(sassLoader).toMatchObject({ options: { prependData: '@import "@/uni.scss";' } })
    expect((sassLoader as { options?: Record<string, unknown> }).options).not.toHaveProperty('additionalData')
    expect(rules).toHaveLength(1)
  })
})

function runEmit(
  handler: ((compilation: WebpackCompilationLike, callback: (error?: Error) => void) => void) | undefined,
  compilation: WebpackCompilationLike,
): Promise<void> {
  return new Promise<void>((resolve, reject) => handler?.(compilation, error => error ? reject(error) : resolve()))
}
