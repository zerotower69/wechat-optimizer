import type { McpHeartbeatState } from '@kaitow/wechat-optimizer-core'
import { afterEach, expect, it, vi } from 'vitest'
import { startMcpHeartbeatMonitor } from './mcp-heartbeat-monitor'

afterEach(() => vi.useRealTimers())

it('emits only when the MCP heartbeat status changes and stops cleanly', () => {
  vi.useFakeTimers()
  let current: McpHeartbeatState = { status: 'offline' }
  const changes: McpHeartbeatState[] = []
  const monitor = startMcpHeartbeatMonitor({
    root: '.',
    interval: 100,
    read: () => current,
    onChange: state => changes.push(state),
  })

  vi.advanceTimersByTime(100)
  expect(changes).toEqual([])

  current = { status: 'available', lastSeenAt: 1_000 }
  vi.advanceTimersByTime(100)
  vi.advanceTimersByTime(100)
  expect(changes).toEqual([{ status: 'available', lastSeenAt: 1_000 }])

  current = { status: 'stale', lastSeenAt: 1_000 }
  vi.advanceTimersByTime(100)
  monitor.close()
  current = { status: 'offline' }
  vi.advanceTimersByTime(100)
  expect(changes).toEqual([
    { status: 'available', lastSeenAt: 1_000 },
    { status: 'stale', lastSeenAt: 1_000 },
  ])
})
