import type { ProjectWatcherDetail } from './watcher'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { optimizerReportCacheDirectory } from '@kaitow/wechat-optimizer-core'
import { afterEach, expect, it } from 'vitest'
import { resolveWatchedChange, startProjectWatcher } from './watcher'

const roots: string[] = []
afterEach(() => {
  roots.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true }))
})

function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kaitow-watcher-'))
  roots.push(root)
  return root
}

it('keeps concrete file changes as-is', () => {
  const root = makeRoot()
  const file = path.join(root, 'dependency-graph.after.json')
  fs.writeFileSync(file, '{}')
  expect(resolveWatchedChange(root, 'dependency-graph.after.json')).toBe(file)
})

it('falls back to the newest file when the event names the watched directory itself', () => {
  const root = makeRoot()
  const file = path.join(root, 'strategy-decisions.json')
  fs.writeFileSync(file, '{}')
  expect(resolveWatchedChange(root, path.basename(root))).toBe(file)
})

it('scans directory events for the newest file', () => {
  const root = makeRoot()
  const older = path.join(root, 'dependency-graph.before.json')
  const newer = path.join(root, 'dependency-graph.after.json')
  fs.writeFileSync(older, '{}')
  fs.writeFileSync(newer, '{}')
  const past = new Date(Date.now() - 5000)
  fs.utimesSync(older, past, past)
  expect(resolveWatchedChange(root, null)).toBe(newer)
})

it('returns the watched file target when no filename is provided', () => {
  const root = makeRoot()
  const config = path.join(root, 'inspector.config.ts')
  fs.writeFileSync(config, 'export {}')
  expect(resolveWatchedChange(config, null)).toBe(config)
})

it('observes the report directory when it is created after the watcher starts', async () => {
  const root = makeRoot()
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"demo"}')
  const events: ProjectWatcherDetail[] = []
  const watcher = startProjectWatcher(root, event => events.push(event))
  try {
    const reportDirectory = path.join(root, optimizerReportCacheDirectory)
    fs.mkdirSync(reportDirectory, { recursive: true })
    await waitFor(() => events.some(event => event.event === 'report.updated'))
    fs.writeFileSync(path.join(reportDirectory, 'dependency-graph.after.json'), '{}')
    await waitFor(() => events.some(event => event.file.endsWith('dependency-graph.after.json')))
  }
  finally {
    watcher.close()
  }
}, 15_000)

it('observes atomically replaced config files through the project directory', async () => {
  const root = makeRoot()
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"demo"}')
  fs.writeFileSync(path.join(root, 'inspector.config.ts'), 'export default {}')
  const events: ProjectWatcherDetail[] = []
  const watcher = startProjectWatcher(root, event => events.push(event))
  try {
    const replacement = path.join(root, 'inspector.config.next.ts')
    fs.writeFileSync(replacement, 'export default { optimizer: {} }')
    fs.renameSync(replacement, path.join(root, 'inspector.config.ts'))
    await waitFor(() => events.some(event => event.event === 'config.updated'))
  }
  finally {
    watcher.close()
  }
}, 15_000)

async function waitFor(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 10_000
  while (!predicate()) {
    if (Date.now() > deadline)
      throw new Error('Timed out waiting for watcher event')
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}
