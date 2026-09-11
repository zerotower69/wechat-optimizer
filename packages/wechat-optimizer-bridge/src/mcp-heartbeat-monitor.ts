import type { McpHeartbeatState } from '@kaitow/wechat-optimizer-core'
import { MCP_HEARTBEAT_INTERVAL, readMcpHeartbeatStatus } from '@kaitow/wechat-optimizer-core'

export interface McpHeartbeatMonitor {
  close: () => void
}

export interface McpHeartbeatMonitorOptions {
  root: string
  interval?: number
  read?: () => McpHeartbeatState
  onChange: (state: McpHeartbeatState) => void
}

export function startMcpHeartbeatMonitor(options: McpHeartbeatMonitorOptions): McpHeartbeatMonitor {
  const read = options.read ?? (() => readMcpHeartbeatStatus(options.root))
  let previousStatus = read().status
  const timer = setInterval(() => {
    const current = read()
    if (current.status === previousStatus)
      return
    previousStatus = current.status
    options.onChange(current)
  }, options.interval ?? MCP_HEARTBEAT_INTERVAL)
  timer.unref()
  return { close: () => clearInterval(timer) }
}
