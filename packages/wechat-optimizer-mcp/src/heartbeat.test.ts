import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { mcpHeartbeatPath } from '@kaitow/wechat-optimizer-core'
import { afterEach, expect, it, vi } from 'vitest'
import { startMcpHeartbeat } from './heartbeat'

const fixtures: string[] = []

afterEach(() => {
  vi.useRealTimers()
  fixtures.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true }))
})

it('writes immediately, refreshes periodically, and removes its own heartbeat on stop', () => {
  vi.useFakeTimers()
  vi.setSystemTime(1_000)
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-mcp-runtime-'))
  fixtures.push(root)

  const heartbeat = startMcpHeartbeat(root, { interval: 100, pid: 42 })
  expect(JSON.parse(fs.readFileSync(mcpHeartbeatPath(root), 'utf8'))).toMatchObject({ pid: 42, startedAt: 1_000, updatedAt: 1_000 })

  vi.advanceTimersByTime(100)
  expect(JSON.parse(fs.readFileSync(mcpHeartbeatPath(root), 'utf8'))).toMatchObject({ pid: 42, startedAt: 1_000, updatedAt: 1_100 })

  heartbeat.stop()
  expect(fs.existsSync(mcpHeartbeatPath(root))).toBe(false)
})
