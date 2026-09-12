import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const root = process.cwd()
const directories = ['packages/wechat-optimizer-core', 'packages/wechat-optimizer', 'packages/wechat-optimizer-webpack', 'packages/wechat-optimizer-bridge', 'packages/wechat-optimizer-inspector', 'packages/wechat-optimizer-inspector-web', 'packages/wechat-optimizer-mcp', 'packages/wechat-artifact-analyzer']
const manifests = directories.map(directory => JSON.parse(fs.readFileSync(path.join(root, directory, 'package.json'), 'utf8')))
const versions = new Set(manifests.map(manifest => manifest.version))
if (versions.size !== 1)
  throw new Error(`Published package versions are not synchronized: ${[...versions].join(', ')}`)
for (const manifest of manifests) {
  if (!manifest.publishConfig || manifest.publishConfig.access !== 'public')
    throw new Error(`${manifest.name} must have publishConfig.access=public`)
  const hasNodeEntrypoint = manifest.exports || (manifest.main && manifest.types)
  const hasWebEntrypoint = manifest.name === '@kaitow/wechat-optimizer-inspector-web'
    && fs.existsSync(path.join(root, 'packages/wechat-optimizer-inspector-web/dist/index.html'))
  if (!hasNodeEntrypoint && !hasWebEntrypoint)
    throw new Error(`${manifest.name} is missing a publishable entrypoint`)
}
console.log(`Publish manifests valid: ${manifests.length} packages at ${manifests[0].version}`)
