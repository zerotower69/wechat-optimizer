import type { AnalysisManager } from './analysis-orchestrator'
import type { AuthorizationOptions } from './auth'
import type { EditorSpawn } from './editor'
import type { BridgeHttpOptions } from './http'
import type { ProjectWatcher } from './watcher'
import { EventEmitter } from 'node:events'
import { createServer } from 'node:http'
import path from 'node:path'
import { AuthorizationManager } from './auth'
import { createDefaultAnalysisManager } from './default-analysis'
import { createBridgeHttpHandler } from './http'
import { startProjectWatcher } from './watcher'
import { resolveDefaultWebDistDir } from './web'
import { attachBridgeWebSocket } from './websocket'

export interface StartBridgeOptions extends Omit<BridgeHttpOptions, 'auth' | 'events' | 'web'> {
  host?: string
  port?: number
  authorization?: Omit<AuthorizationOptions, 'projectRoot'>
  heartbeat?: { interval?: number, timeout?: number }
  watch?: boolean
  spawn?: EditorSpawn
  /** Set `false` to disable the bundled Vue Inspector UI. */
  web?: { distDir?: string } | false
  analysis?: AnalysisManager
  mutation?: { allowMutations?: boolean }
}

export interface BridgeServer {
  url: string
  port: number
  auth: AuthorizationManager
  events: EventEmitter
  web?: { distDir: string }
  analysis?: AnalysisManager
  close: () => Promise<void>
}

export async function startBridgeServer(options: StartBridgeOptions): Promise<BridgeServer> {
  const events = new EventEmitter()
  const auth = new AuthorizationManager({ projectRoot: options.root, ...options.authorization })
  const allowedOrigins = options.allowedOrigins ? [...options.allowedOrigins] : []
  const webDistDir = options.web === false ? undefined : options.web?.distDir ?? resolveDefaultWebDistDir()
  const web = webDistDir ? { distDir: path.resolve(webDistDir) } : undefined
  const analysis = options.analysis ?? await createDefaultAnalysisManager(options.root)
  const server = createServer(createBridgeHttpHandler({ ...options, allowedOrigins, auth, events, web, analysis }))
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
    close: async () => {
      watcher?.close()
      websocket.close()
      await new Promise<void>((resolve, reject) => server.close(error => (error ? reject(error) : resolve())))
    },
  }
}
