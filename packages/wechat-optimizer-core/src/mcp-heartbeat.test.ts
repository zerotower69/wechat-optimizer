import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { mcpHeartbeatPath, readMcpHeartbeatStatus, writeMcpHeartbeat } from './mcp-heartbeat'

const fixtures: string[] = []

function createFixture(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-mcp-heartbeat-'))
  fixtures.push(root)
  return root
}

afterEach(() => fixtures.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true })))

it('reports missing and invalid heartbeat files as offline', () => {
  const root = createFixture()
  expect(readMcpHeartbeatStatus(root, { now: 20_000 })).toEqual({ status: 'offline' })

  fs.mkdirSync(path.dirname(mcpHeartbeatPath(root)), { recursive: true })
  fs.writeFileSync(mcpHeartbeatPath(root), '{')
  expect(readMcpHeartbeatStatus(root, { now: 20_000 })).toEqual({ status: 'offline' })
})

it('reports fresh heartbeat as available and expired heartbeat as stale', () => {
  const root = createFixture()
  writeMcpHeartbeat(root, { pid: 42, startedAt: 1_000, updatedAt: 10_000 })

  expect(readMcpHeartbeatStatus(root, { now: 20_000, staleAfter: 15_000 })).toEqual({
    status: 'available',
    lastSeenAt: 10_000,
  })
  expect(readMcpHeartbeatStatus(root, { now: 30_001, staleAfter: 15_000, isProcessAlive: () => true })).toEqual({
    status: 'stale',
    lastSeenAt: 10_000,
  })
  expect(readMcpHeartbeatStatus(root, { now: 30_001, staleAfter: 15_000, isProcessAlive: () => false })).toEqual({
    status: 'offline',
    lastSeenAt: 10_000,
  })
})
