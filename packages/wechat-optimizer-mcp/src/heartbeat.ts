import process from 'node:process'
import { MCP_HEARTBEAT_INTERVAL, removeMcpHeartbeat, writeMcpHeartbeat } from '@kaitow/wechat-optimizer-core'

export interface McpHeartbeatHandle {
  stop: () => void
}

export interface McpHeartbeatOptions {
  interval?: number
  pid?: number
  onError?: (error: unknown) => void
}

export function startMcpHeartbeat(root: string, options: McpHeartbeatOptions = {}): McpHeartbeatHandle {
  const pid = options.pid ?? process.pid
  const startedAt = Date.now()
  const write = () => {
    try {
      writeMcpHeartbeat(root, { pid, startedAt, updatedAt: Date.now() })
    }
    catch (error) {
      options.onError?.(error)
    }
  }
  write()
  const timer = setInterval(write, options.interval ?? MCP_HEARTBEAT_INTERVAL)
  timer.unref()
  let stopped = false
  return {
    stop() {
      if (stopped)
        return
      stopped = true
      clearInterval(timer)
      removeMcpHeartbeat(root, pid)
    },
  }
}
