import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const linkScript = path.join(workspaceRoot, 'scripts/link-app.mjs')
const unlinkScript = path.join(workspaceRoot, 'scripts/unlink-app.mjs')
const packageDirectory = path.join(workspaceRoot, 'packages/wechat-optimizer')
const inspectorDirectory = path.join(workspaceRoot, 'packages/wechat-optimizer-inspector')

function createConsumer() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'uni-ku-consumer-'))
  fs.mkdirSync(path.join(directory, 'node_modules'), { recursive: true })
  fs.writeFileSync(path.join(directory, 'package.json'), '{"name":"temporary-consumer"}\n')
  return directory
}

function run(script, args) {
  return execFileSync(process.execPath, [script, ...args], { encoding: 'utf8' })
}

test('link and unlink only manage the link created by the tool', () => {
  const appDirectory = createConsumer()
  const targetPath = path.join(appDirectory, 'node_modules/@kaitow/wechat-optimizer')

  run(linkScript, ['--app-dir', appDirectory, '--package', '@kaitow/wechat-optimizer'])
  assert.equal(fs.realpathSync(targetPath), fs.realpathSync(packageDirectory))
  assert.match(run(linkScript, ['--app-dir', appDirectory]), /Already linked/)
  run(unlinkScript, ['--app-dir', appDirectory])
  assert.equal(fs.existsSync(targetPath), false)
})

test('refuses to replace a consumer-owned package directory', () => {
  const appDirectory = createConsumer()
  const targetDirectory = path.join(appDirectory, 'node_modules/@kaitow/wechat-optimizer')
  fs.mkdirSync(targetDirectory, { recursive: true })

  assert.throws(
    () => run(linkScript, ['--app-dir', appDirectory]),
    /Refusing to replace existing directory/,
  )
})

test('refuses to unlink a changed target', () => {
  const appDirectory = createConsumer()
  const targetPath = path.join(appDirectory, 'node_modules/@kaitow/wechat-optimizer')
  run(linkScript, ['--app-dir', appDirectory])
  fs.unlinkSync(targetPath)
  fs.symlinkSync(workspaceRoot, targetPath, 'junction')

  assert.throws(
    () => run(unlinkScript, ['--app-dir', appDirectory]),
    /Link target changed/,
  )
})

test('links package bin entries so the consumer can resolve local CLI commands', () => {
  const appDirectory = createConsumer()
  const binPath = path.join(appDirectory, 'node_modules/.bin/wechat-inspector-legacy')

  run(linkScript, ['--app-dir', appDirectory, '--package', '@kaitow/wechat-optimizer-inspector'])
  assert.equal(fs.realpathSync(binPath), fs.realpathSync(path.join(inspectorDirectory, 'dist/cli.mjs')))

  run(unlinkScript, ['--app-dir', appDirectory, '--package', '@kaitow/wechat-optimizer-inspector'])
  assert.equal(fs.existsSync(binPath), false)
})
