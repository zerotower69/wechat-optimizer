import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const versionScript = path.join(workspaceRoot, 'scripts/version-packages.mjs')
const publishedPackageDirectories = [
  'packages/uniapp-optimizer',
  'packages/uniapp-optimizer-inspector',
  'packages/wechat-artifact-analyzer',
]

function createWorkspace(versions = ['1.0.0', '1.0.0', '1.0.0']) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-uniapp-versioning-'))
  fs.writeFileSync(path.join(directory, 'package.json'), `${JSON.stringify({
    name: '@zero/uniapp-optimizer-workspace',
    private: true,
    version: '0.1.0',
  }, null, 2)}\n`)

  publishedPackageDirectories.forEach((packageDirectory, index) => {
    const manifestPath = path.join(directory, packageDirectory, 'package.json')
    fs.mkdirSync(path.dirname(manifestPath), { recursive: true })
    fs.writeFileSync(manifestPath, `${JSON.stringify({
      name: `@zero/test-package-${index}`,
      version: versions[index],
    }, null, 2)}\n`)
  })

  return directory
}

function readVersions(directory) {
  return publishedPackageDirectories.map((packageDirectory) => JSON.parse(fs.readFileSync(
    path.join(directory, packageDirectory, 'package.json'),
    'utf8',
  )).version)
}

function runVersionCommand(directory, ...args) {
  try {
    return execFileSync(process.execPath, [versionScript, ...args, '--workspace-dir', directory], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  }
  catch (error) {
    throw new Error(error.stderr)
  }
}

test('increments all published packages without changing the private workspace version', () => {
  const directory = createWorkspace()

  const output = runVersionCommand(directory, 'minor')

  assert.deepEqual(readVersions(directory), ['1.1.0', '1.1.0', '1.1.0'])
  assert.equal(JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8')).version, '0.1.0')
  assert.match(output, /1\.0\.0 -> 1\.1\.0/)
})

test('accepts an explicit semantic version', () => {
  const directory = createWorkspace()

  runVersionCommand(directory, '2.4.6')

  assert.deepEqual(readVersions(directory), ['2.4.6', '2.4.6', '2.4.6'])
})

test('refuses to overwrite mismatched published package versions', () => {
  const directory = createWorkspace(['1.0.0', '1.0.1', '1.0.0'])

  assert.throws(
    () => runVersionCommand(directory, 'patch'),
    /Published package versions must match/,
  )
  assert.deepEqual(readVersions(directory), ['1.0.0', '1.0.1', '1.0.0'])
})

test('rejects invalid version input', () => {
  const directory = createWorkspace()

  assert.throws(
    () => runVersionCommand(directory, 'banana'),
    /Expected patch, minor, major, or a semantic version/,
  )
})

test('prints usage information for the help flag', () => {
  const result = spawnSync(process.execPath, [versionScript, '--help'], {
    encoding: 'utf8',
  })

  assert.equal(result.status, 0)
  assert.match(result.stdout, /Usage: pnpm version:packages/)
})
