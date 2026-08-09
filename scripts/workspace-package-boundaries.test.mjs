import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('workspace declares core, bridge, and mcp packages', () => {
  for (const packageName of [
    'packages/wechat-optimizer-core/package.json',
    'packages/wechat-optimizer-bridge/package.json',
    'packages/wechat-optimizer-mcp/package.json',
  ]) {
    assert.equal(fs.existsSync(path.join(workspaceRoot, packageName)), true, packageName)
  }
})

test('workspace scripts expose core, bridge, and mcp build and test commands', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(workspaceRoot, 'package.json'), 'utf8'))
  for (const scriptName of ['build:core', 'test:core', 'build:bridge', 'test:bridge', 'build:mcp', 'test:mcp']) {
    assert.ok(manifest.scripts[scriptName], scriptName)
  }
})
