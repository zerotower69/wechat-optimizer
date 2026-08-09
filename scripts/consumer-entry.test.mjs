import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { getConsumerEntryStatePath, inspectConsumerEntry, restoreConsumerEntry, switchConsumerEntry } from './consumer-entry-utils.mjs'

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function createConsumer() {
  const appDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'uni-ku-entry-consumer-'))
  fs.writeFileSync(path.join(appDirectory, 'vite.config.mts'), [
    'import Optimization from \'./plugins/vite-wechat-optimizer/src/index\';',
    'import { createNodeModulesPackagePlacementStrategy } from \'./plugins/vite-wechat-optimizer/src/utils/uniapp\';',
  ].join('\n'))
  return appDirectory
}

test('switches source imports only after an explicit write operation and restores the exact file', () => {
  const appDirectory = createConsumer()
  const configPath = path.join(appDirectory, 'vite.config.mts')
  const originalContent = fs.readFileSync(configPath, 'utf8')
  assert.equal(inspectConsumerEntry(configPath).mode, 'source')

  const switched = switchConsumerEntry(workspaceRoot, appDirectory)
  assert.equal(switched.changed, true)
  assert.equal(inspectConsumerEntry(configPath).mode, 'package')
  assert.equal(fs.existsSync(getConsumerEntryStatePath(workspaceRoot, appDirectory)), true)

  restoreConsumerEntry(workspaceRoot, appDirectory)
  assert.equal(fs.readFileSync(configPath, 'utf8'), originalContent)
})

test('refuses to restore if another change was made after switching', () => {
  const appDirectory = createConsumer()
  const configPath = path.join(appDirectory, 'vite.config.mts')
  switchConsumerEntry(workspaceRoot, appDirectory)
  fs.appendFileSync(configPath, '\n// external change\n')

  assert.throws(
    () => restoreConsumerEntry(workspaceRoot, appDirectory),
    /Consumer config changed after switching/,
  )
})
