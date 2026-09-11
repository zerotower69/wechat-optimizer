import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { OptimizerPlugin as OptimizerPlugin4 } from './webpack4'
import { OptimizerPlugin as OptimizerPlugin5 } from './webpack5'

const require = createRequire(import.meta.url)
const webpack4 = require('webpack4')
const webpack5 = require('webpack5')

describe('real webpack integrations', () => {
  it.skipIf(Number.parseInt(process.versions.node.split('.')[0], 10) >= 17)('collects a source graph from webpack 4.46.0', async () => {
    const report = await compile(webpack4, new OptimizerPlugin4(), 4)
    expect(report.compiler.version).toMatch(/^4\./)
    expect(report.sourceGraph.nodes.length).toBeGreaterThanOrEqual(2)
    expect(report.sourceGraph.relations.length).toBeGreaterThanOrEqual(1)
  }, 30_000)

  it('collects a source graph from webpack 5', async () => {
    const report = await compile(webpack5, new OptimizerPlugin5(), 5)
    expect(report.compiler.version).toMatch(/^5\./)
    expect(report.sourceGraph.nodes.length).toBeGreaterThanOrEqual(2)
    expect(report.sourceGraph.relations.length).toBeGreaterThanOrEqual(1)
  }, 30_000)
})

async function compile(webpack: any, plugin: unknown, major: 4 | 5) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `wechat-optimizer-webpack${major}-`))
  fs.mkdirSync(path.join(root, 'src'), { recursive: true })
  fs.writeFileSync(path.join(root, 'src/index.js'), 'const value = require("./value")\nmodule.exports = value\n')
  fs.writeFileSync(path.join(root, 'src/value.js'), 'module.exports = 42\n')
  const compiler = webpack({
    mode: 'development',
    context: root,
    entry: './src/index.js',
    output: { path: path.join(root, 'dist'), filename: 'app.js', hashFunction: 'sha256' },
    plugins: [plugin],
  })
  await new Promise<void>((resolve, reject) => compiler.run((error: Error | null, stats: any) => {
    compiler.close?.(() => {})
    if (error)
      return reject(error)
    if (stats?.hasErrors())
      return reject(new Error(stats.toString({ all: false, errors: true })))
    resolve()
  }))
  return JSON.parse(fs.readFileSync(path.join(root, 'mini-program-optimizer/analysis.json'), 'utf8'))
}
