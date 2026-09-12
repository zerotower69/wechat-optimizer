import type { OptimizerMcpServerOptions } from '@kaitow/wechat-optimizer-mcp'
import type { AnalysisManager } from './analysis-orchestrator'
import type { AuthorizationOptions } from './auth'
import type { EditorSpawn } from './editor'
import type { BridgeHttpOptions } from './http'
import type { BridgeStoragePaths } from './storage-paths'
import type { ProjectWatcher } from './watcher'
import { EventEmitter } from 'node:events'
import { createServer } from 'node:http'
import path from 'node:path'
import { createOptimizerMcpHttpHandler } from '@kaitow/wechat-optimizer-mcp'
import { AuthorizationManager } from './auth'
import { createDefaultAnalysisManager } from './default-analysis'
import { createBridgeHttpHandler } from './http'
import { startMcpHeartbeatMonitor } from './mcp-heartbeat-monitor'
import { resolveBridgeStoragePaths } from './storage-paths'
import { startProjectWatcher } from './watcher'
import { resolveDefaultWebDistDir } from './web'
import { attachBridgeWebSocket } from './websocket'

export interface StartBridgeOptions extends Omit<BridgeHttpOptions, 'auth' | 'events' | 'web' | 'mcpState'> {
  host?: string
  port?: number
  authorization?: Omit<AuthorizationOptions, 'projectRoot'>
  heartbeat?: { interval?: number, timeout?: number }
  watch?: boolean
  spawn?: EditorSpawn
  /** Set `false` to disable the bundled Vue Inspector UI. */
  web?: { distDir?: string } | false
  analysis?: AnalysisManager
  /** Embedded Streamable HTTP MCP endpoint at `/mcp`; set `false` to disable. */
  mcp?: OptimizerMcpServerOptions | false
}

export interface BridgeServer {
  url: string
  port: number
  auth: AuthorizationManager
  events: EventEmitter
  web?: { distDir: string }
  analysis?: AnalysisManager
  mcp?: { url: string }
  storage: BridgeStoragePaths
  close: () => Promise<void>
}

export async function startBridgeServer(options: StartBridgeOptions): Promise<BridgeServer> {
  const events = new EventEmitter()
  const auth = new AuthorizationManager({ projectRoot: options.root, ...options.authorization })
  const allowedOrigins = options.allowedOrigins ? [...options.allowedOrigins] : []
  const webDistDir = options.web === false ? undefined : options.web?.distDir ?? resolveDefaultWebDistDir()
  const web = webDistDir ? { distDir: path.resolve(webDistDir) } : undefined
  const analysis = options.analysis ?? await createDefaultAnalysisManager(options.root)
  const mcpHandler = options.mcp === false
    ? undefined
    : createOptimizerMcpHttpHandler(options.root, {
        source: options.source,
        spawn: options.spawn,
        ...(options.mcp ?? {}),
      })
  const bridgeHttpHandler = createBridgeHttpHandler({
    ...options,
    allowedOrigins,
    auth,
    events,
    web,
    analysis,
    mcpState: mcpHandler ? () => ({ status: 'available', lastSeenAt: Date.now() }) : undefined,
  })
  const server = createServer((request, response) => {
    void (async () => {
      if (mcpHandler && await mcpHandler.handle(request, response))
        return
      await bridgeHttpHandler(request, response)
    })().catch((error) => {
      if (!response.headersSent)
        response.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
      if (!response.writableEnded)
        response.end(JSON.stringify({ error: error instanceof Error ? error.message : 'bridge-request-failed' }))
    })
  })
  const websocket = attachBridgeWebSocket(server, {
    auth,
    root: options.root,
    allowedOrigins,
    heartbeat: options.heartbeat,
    source: options.source,
    events,
    spawn: options.spawn,
    analysis,
  })
  const mcpHeartbeatMonitor = mcpHandler
    ? undefined
    : startMcpHeartbeatMonitor({
        root: options.root,
        onChange: mcp => websocket.broadcast('mcp.status.changed', { mcp, at: Date.now() }),
      })
  let watcher: ProjectWatcher | undefined
  if (options.watch !== false) {
    watcher = startProjectWatcher(options.root, (detail) => {
      if (detail.event !== 'report.updated')
        analysis?.markStale()
      websocket.broadcast(detail.event, { file: detail.file, at: detail.at, cache: detail.event !== 'report.updated' ? 'stale' : undefined })
    })
  }
  const host = options.host ?? '127.0.0.1'
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.port ?? 0, host, () => {
      server.off('error', reject)
      resolve()
    })
  })
  const address = server.address()
  if (!address || typeof address === 'string')
    throw new Error('Unable to resolve Bridge address')
  if (!options.allowedOrigins)
    allowedOrigins.push(`http://${host}:${address.port}`)
  return {
    url: `http://${host}:${address.port}`,
    port: address.port,
    auth,
    events,
    web,
    analysis,
    mcp: mcpHandler ? { url: `http://${host}:${address.port}/mcp` } : undefined,
    storage: resolveBridgeStoragePaths(),
    close: async () => {
      watcher?.close()
      mcpHeartbeatMonitor?.close()
      websocket.close()
      await new Promise<void>((resolve, reject) => server.close(error => (error ? reject(error) : resolve())))
    },
  }
}
