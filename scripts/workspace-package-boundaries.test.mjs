import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'vitest'

test('workspace declares core, bridge, and mcp packages', () => {
  for (const packageName of [
    'packages/uniapp-optimizer-core/package.json',
    'packages/uniapp-optimizer-bridge/package.json',
    'packages/uniapp-optimizer-mcp/package.json',
  ]) {
    assert.equal(fs.existsSync(packageName), true, packageName)
  }
})
