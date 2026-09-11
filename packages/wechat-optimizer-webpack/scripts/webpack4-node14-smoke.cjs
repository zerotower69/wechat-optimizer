const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const webpack = require('webpack4')
const { OptimizerPlugin } = require('../dist/webpack4.cjs')

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wechat-optimizer-webpack4-node14-'))
fs.mkdirSync(path.join(root, 'src'), { recursive: true })
fs.writeFileSync(path.join(root, 'src/index.js'), 'const value = require("./value")\nmodule.exports = value\n')
fs.writeFileSync(path.join(root, 'src/value.js'), 'module.exports = 42\n')

const compiler = webpack({
  mode: 'development',
  context: root,
  entry: './src/index.js',
  output: { path: path.join(root, 'dist'), filename: 'app.js' },
  plugins: [new OptimizerPlugin()],
})

compiler.run((error, stats) => {
  if (error)
    throw error
  if (stats.hasErrors())
    throw new Error(stats.toString({ all: false, errors: true }))
  const report = JSON.parse(fs.readFileSync(path.join(root, 'mini-program-optimizer/analysis.json'), 'utf8'))
  if (report.sourceGraph.nodes.length < 2 || report.sourceGraph.relations.length < 1)
    throw new Error('webpack 4 source graph was incomplete')
  process.stdout.write(`webpack=${webpack.version} node=${process.version} nodes=${report.sourceGraph.nodes.length} relations=${report.sourceGraph.relations.length}\n`)
})
