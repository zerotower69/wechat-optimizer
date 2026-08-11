import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

export const MCP_HEARTBEAT_INTERVAL = 5_000
export const MCP_HEARTBEAT_STALE_AFTER = 15_000

export type McpHeartbeatStatus = 'available' | 'stale' | 'offline'

export interface McpHeartbeatRecord {
  service: 'wechat-inspector-mcp'
  pid: number
  startedAt: number
  updatedAt: number
}

export interface McpHeartbeatState {
  status: McpHeartbeatStatus
  lastSeenAt?: number
}

export function mcpHeartbeatPath(root: string): string {
  return path.join(root, 'node_modules/.cache/zero-wechat-optimizer/mcp-heartbeat.json')
}

export function writeMcpHeartbeat(root: string, heartbeat: Omit<McpHeartbeatRecord, 'service'>): void {
  const filename = mcpHeartbeatPath(root)
  const temporary = `${filename}.${heartbeat.pid}.tmp`
  fs.mkdirSync(path.dirname(filename), { recursive: true })
  fs.writeFileSync(temporary, JSON.stringify({ service: 'wechat-inspector-mcp', ...heartbeat }))
  fs.renameSync(temporary, filename)
}

export function removeMcpHeartbeat(root: string, pid: number): void {
  const filename = mcpHeartbeatPath(root)
  const heartbeat = readMcpHeartbeat(filename)
  if (heartbeat?.pid === pid)
    fs.rmSync(filename, { force: true })
}

export function readMcpHeartbeatStatus(
  root: string,
  options: { now?: number, staleAfter?: number, isProcessAlive?: (pid: number) => boolean } = {},
): McpHeartbeatState {
  const heartbeat = readMcpHeartbeat(mcpHeartbeatPath(root))
  if (!heartbeat)
    return { status: 'offline' }
  const staleAfter = options.staleAfter ?? MCP_HEARTBEAT_STALE_AFTER
  const age = (options.now ?? Date.now()) - heartbeat.updatedAt
  const isProcessAlive = options.isProcessAlive ?? processIsAlive
  const status = age <= staleAfter ? 'available' : isProcessAlive(heartbeat.pid) ? 'stale' : 'offline'
  return { status, lastSeenAt: heartbeat.updatedAt }
}

function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  }
  catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

function readMcpHeartbeat(filename: string): McpHeartbeatRecord | undefined {
  try {
    const value = JSON.parse(fs.readFileSync(filename, 'utf8')) as Record<string, unknown>
    if (value.service !== 'wechat-inspector-mcp'
      || !Number.isFinite(value.pid)
      || !Number.isFinite(value.startedAt)
      || !Number.isFinite(value.updatedAt)) {
      return undefined
    }
    return value as unknown as McpHeartbeatRecord
  }
  catch {
    return undefined
  }
}
