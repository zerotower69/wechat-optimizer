import type { FetchLike, McpHeartbeatState } from '@kaitow/wechat-optimizer-core'

export type { McpHeartbeatState } from '@kaitow/wechat-optimizer-core'

export type BridgeConnectionState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'failed'

export interface BridgeConnectionError {
  code: 'network' | 'unauthorized' | 'bridge-error'
  message: string
  status?: number
  cause?: unknown
}

export interface BridgeCapabilities {
  project: boolean
  report: boolean
  sourceRead: boolean
  sourceOpen: boolean
  dependencies?: boolean
  packageInstall?: boolean
}

export type DependencySection = 'dependencies' | 'devDependencies' | 'optionalDependencies' | 'peerDependencies'

export interface DependencyRegistryInfo {
  url: string
  source: 'default' | 'project-npmrc' | 'override'
  configFile?: '.npmrc'
  scope?: string
}

export interface TerminalRegistryInfo {
  url: string
  source: 'environment' | 'project-npmrc' | 'user-npmrc' | 'default'
  configFile?: '.npmrc' | '~/.npmrc'
}

export interface ProjectDependency {
  name: string
  current: string
  section: DependencySection
  registry: DependencyRegistryInfo
}

export interface ProjectDependenciesResponse {
  project: { name?: string, version?: string }
  packageJson: string
  packageManager: 'pnpm' | 'npm' | 'yarn' | 'bun'
  revision: string
  installEnabled: boolean
  npmrc?: '.npmrc'
  environment: {
    nodeVersion: string
    registry: TerminalRegistryInfo
  }
  dependencies: ProjectDependency[]
}

export interface PackageVersionsResponse {
  name: string
  latest?: string
  tags: Record<string, string>
  versions: string[]
  modifiedAt?: string
  registry: DependencyRegistryInfo
}

export interface PeerCompatibilityItem {
  name: string
  required: string
  optional: boolean
  installedVersion?: string
  declaredRange?: string
  status: 'compatible' | 'incompatible' | 'missing' | 'unknown'
  reason: string
}

export interface DependencyCompatibilityResponse {
  name: string
  version: string
  compatible: boolean
  blocking: boolean
  peers: PeerCompatibilityItem[]
}

export interface InstallDependencyRequest {
  name: string
  version: string
  section: DependencySection
  confirmation: string
}

export interface BridgeAuthorizationStatus {
  status: 'pending' | 'authorized' | 'revoked'
  required?: boolean
  expiresAt?: number
}

export interface BridgeHealth {
  service: string
  protocolVersion: string
  authorization: BridgeAuthorizationStatus
  mcp: McpHeartbeatState
  capabilities: BridgeCapabilities
}

export interface BridgeEvent {
  type: string
  [key: string]: unknown
}

export interface BridgeWebSocketLike {
  send: (data: string) => void
  close: () => void
  addEventListener: (type: 'open' | 'message' | 'close' | 'error', listener: (event: { data?: unknown }) => void) => void
}

export interface BridgeClientOptions {
  baseUrl?: string
  token?: string
  fetch?: FetchLike
  reconnectDelays?: readonly number[]
  webSocketFactory?: (url: string) => BridgeWebSocketLike
  onEvent?: (event: BridgeEvent) => void
  onStateChange?: (state: BridgeConnectionState) => void
  onUnauthorized?: () => void
}

const DEFAULT_RECONNECT_DELAYS = [1_000, 2_000, 5_000, 10_000, 30_000] as const
const DEFAULT_HEARTBEAT_INTERVAL = 15_000

export class BridgeClient {
  state: BridgeConnectionState = 'idle'
  capabilities?: BridgeCapabilities
  authorizationRequired = true
  baseUrl: string

  private token?: string
  private readonly fetcher: FetchLike
  private readonly reconnectDelays: readonly number[]
  private readonly webSocketFactory: (url: string) => BridgeWebSocketLike
  private readonly onEvent?: (event: BridgeEvent) => void
  private readonly onStateChange?: (state: BridgeConnectionState) => void
  private readonly onUnauthorized?: () => void
  private socket?: BridgeWebSocketLike
  private reconnectAttempt = 0
  private reconnectTimer?: ReturnType<typeof setTimeout>
  private heartbeatTimer?: ReturnType<typeof setInterval>
  private disposed = false

  constructor(options: BridgeClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? 'http://127.0.0.1:4173').replace(/\/$/, '')
    this.token = options.token
    this.fetcher = options.fetch ?? (() => {
      if (typeof globalThis.fetch !== 'function')
        throw new Error('A fetch implementation is required in this environment.')
      return globalThis.fetch.bind(globalThis)
    })()
    this.reconnectDelays = options.reconnectDelays ?? DEFAULT_RECONNECT_DELAYS
    this.webSocketFactory = options.webSocketFactory ?? ((url: string) => new WebSocket(url) as unknown as BridgeWebSocketLike)
    this.onEvent = options.onEvent
    this.onStateChange = options.onStateChange
    this.onUnauthorized = options.onUnauthorized
  }

  setToken(token: string | undefined) {
    this.token = token
  }

  hasToken(): boolean {
    return Boolean(this.token)
  }

  get websocketUrl(): string {
    return `${this.baseUrl.replace(/^http/, 'ws')}/source`
  }

  async connect(): Promise<void> {
    this.setState('connecting')
    try {
      const health = await this.health()
      this.capabilities = health.capabilities
      this.authorizationRequired = health.authorization.required !== false
      if (!this.authorizationRequired || this.hasToken())
        await this.openSocket()
      this.reconnectAttempt = 0
      this.setState('connected')
    }
    catch (error) {
      this.setState('failed')
      throw error
    }
  }

  handleClose() {
    if (this.disposed || this.state === 'failed')
      return
    this.stopHeartbeat()
    if (this.reconnectAttempt >= this.reconnectDelays.length) {
      this.setState('failed')
      return
    }
    this.setState('reconnecting')
    const delay = this.reconnectDelays[Math.min(this.reconnectAttempt, this.reconnectDelays.length - 1)]
    this.reconnectAttempt += 1
    this.reconnectTimer = setTimeout(() => {
      this.connect().catch(() => this.handleClose())
    }, delay)
  }

  close() {
    this.disposed = true
    if (this.reconnectTimer)
      clearTimeout(this.reconnectTimer)
    this.stopHeartbeat()
    this.socket?.close()
    this.socket = undefined
    this.setState('idle')
  }

  async health(): Promise<BridgeHealth> {
    const health = await this.get('/api/health', false) as Promise<BridgeHealth>
    return health
  }

  async manifest() {
    return this.get('/api/project/manifest', false)
  }

  async inspect() { return this.get('/api/project/inspect', false) as Promise<Record<string, unknown>> }

  async dependencies() { return this.get('/api/project/dependencies', true) as Promise<ProjectDependenciesResponse> }

  async dependencyVersions(name: string) {
    return this.get(`/api/project/dependencies/versions/${encodeURIComponent(name)}`, true) as Promise<PackageVersionsResponse>
  }

  async dependencyCompatibility(name: string, version: string) {
    return this.get(`/api/project/dependencies/compatibility/${encodeURIComponent(name)}/${encodeURIComponent(version)}`, true) as Promise<DependencyCompatibilityResponse>
  }

  async installDependency(request: InstallDependencyRequest) {
    return this.post('/api/project/dependencies/install', request, true) as Promise<Record<string, unknown>>
  }

  async adapters() { return this.get('/api/adapters', false) as Promise<unknown[]> }

  async nodeRuntime() { return this.get('/api/project/node-runtime', true) as Promise<Record<string, unknown>> }

  async configureNodeRuntime(version: string, install = true) {
    return this.post('/api/project/node-runtime', { version, install }, true) as Promise<Record<string, unknown>>
  }

  async status() { return this.get('/api/analysis/status', true) as Promise<Record<string, unknown>> }

  async logs() { return this.get('/api/analysis/logs', true) as Promise<Record<string, unknown>> }

  async report() { return this.get('/api/analysis/report', true) }

  async run(plan: unknown, revision: string) { return this.post('/api/analysis/run', { plan, revision }, true) }

  async cancel() { return this.post('/api/analysis/cancel', {}, true) }

  async summary() {
    return this.get('/api/report/summary', false)
  }

  async stage(stage: 'before' | 'plan' | 'after') {
    return this.get(`/api/report/stage/${stage}`, false)
  }

  async decisions(filters?: { packageName?: string, strategyName?: string, status?: string, subpackage?: string }) {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(filters ?? {})) {
      if (value)
        params.set(key, value)
    }
    const query = params.toString()
    return this.get(`/api/report/decisions${query ? `?${query}` : ''}`, false)
  }

  async diagnostics() {
    return this.get('/api/diagnostics', false)
  }

  async config() {
    return this.get('/api/config', true)
  }

  async generateConfig(plan: unknown, revision: string) {
    return this.post('/api/project/config', { plan, revision }, true)
  }

  async resolveSource(nodeId: string) {
    return this.get(`/api/source/resolve?nodeId=${encodeURIComponent(nodeId)}`, true)
  }

  async readSource(params: { path: string, startLine?: number, endLine?: number }) {
    const search = new URLSearchParams({ path: params.path })
    if (params.startLine !== undefined)
      search.set('startLine', String(params.startLine))
    if (params.endLine !== undefined)
      search.set('endLine', String(params.endLine))
    return this.get(`/api/source/read?${search.toString()}`, true)
  }

  async openSource(params: { nodeId?: string, path?: string, line?: number, column?: number, mode?: 'preferred' | 'vscode' | 'system' }) {
    return this.post('/api/source/open', params, true)
  }

  async authorize(code: string) {
    const value = await this.post('/api/authorization/confirm', { code }, false) as { token?: string, expiresAt?: number }
    if (value.token)
      this.token = value.token
    return value
  }

  private async openSocket(): Promise<void> {
    const socket = this.webSocketFactory(this.websocketUrl)
    this.socket = socket
    const ready = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const fail = (error: BridgeConnectionError) => {
        socket.close()
        reject(error)
      }
      socket.addEventListener('error', () => fail({ code: 'network', message: 'Bridge WebSocket connection failed.' }))
      socket.addEventListener('close', () => fail({ code: 'network', message: 'Bridge WebSocket closed before it was ready.' }))
      socket.addEventListener('open', () => {
        socket.send(JSON.stringify({ type: 'hello', protocolVersion: '1', token: this.token, client: 'inspector-ui' }))
      })
      socket.addEventListener('message', (event) => {
        let message: Record<string, unknown>
        try {
          message = JSON.parse(String(event.data)) as Record<string, unknown>
        }
        catch {
          return
        }
        if (message.type === 'ready') {
          resolve(message)
        }
        else if (message.type === 'error') {
          this.invalidateAuthorization()
          fail({ code: 'unauthorized', message: 'Bridge rejected the hello handshake.' })
        }
      })
    })
    if (ready.authorized !== true) {
      socket.close()
      this.invalidateAuthorization()
      throw createBridgeError({ code: 'unauthorized', message: 'Bridge handshake did not authorize the session.' })
    }
    socket.addEventListener('message', (event) => {
      try {
        const message = JSON.parse(String(event.data)) as BridgeEvent
        if (message.type && message.type !== 'pong')
          this.onEvent?.(message)
      }
      catch {
        /* non-JSON frames are ignored */
      }
    })
    socket.addEventListener('close', () => {
      if (this.socket === socket)
        this.handleClose()
    })
    this.startHeartbeat()
  }

  private startHeartbeat() {
    this.stopHeartbeat()
    this.heartbeatTimer = setInterval(() => {
      try {
        this.socket?.send(JSON.stringify({ type: 'ping', timestamp: Date.now() }))
      }
      catch {
        /* a broken socket triggers reconnect through the close handler */
      }
    }, DEFAULT_HEARTBEAT_INTERVAL)
    ;(this.heartbeatTimer as { unref?: () => void }).unref?.()
  }

  private stopHeartbeat() {
    if (this.heartbeatTimer)
      clearInterval(this.heartbeatTimer)
    this.heartbeatTimer = undefined
  }

  private setState(state: BridgeConnectionState) {
    if (this.state === state)
      return
    this.state = state
    this.onStateChange?.(state)
  }

  private async get(path: string, secured: boolean) {
    const response = await this.request(path, {}, secured)
    return response.json()
  }

  private async post(path: string, body: unknown, secured: boolean) {
    const response = await this.request(path, { method: 'POST', body: JSON.stringify(body) }, secured)
    return response.json()
  }

  private async request(path: string, init: RequestInit, secured: boolean): Promise<Response> {
    try {
      const response = await this.fetcher(`${this.baseUrl}${path}`, {
        ...init,
        headers: {
          ...(init.headers ?? {}),
          ...(secured && this.token ? { Authorization: `Bearer ${this.token}` } : {}),
          'Content-Type': 'application/json',
        },
      })
      if (!response.ok) {
        if (response.status === 401)
          this.invalidateAuthorization()
        let message = `Bridge request failed (${response.status}).`
        try {
          const body = await response.json() as { message?: unknown }
          if (typeof body.message === 'string' && body.message.trim())
            message = body.message
        }
        catch {}
        throw createBridgeError({ code: response.status === 401 || response.status === 403 ? 'unauthorized' : 'bridge-error', message, status: response.status })
      }
      return response
    }
    catch (error) {
      if (isBridgeError(error))
        throw error
      throw createBridgeError({ code: 'network', message: error instanceof Error ? error.message : 'Bridge is unreachable.', cause: (error as { cause?: unknown })?.cause })
    }
  }

  private invalidateAuthorization(): void {
    this.token = undefined
    this.onUnauthorized?.()
  }
}

function createBridgeError(error: BridgeConnectionError): Error & BridgeConnectionError {
  return Object.assign(new Error(error.message), error)
}

function isBridgeError(value: unknown): value is BridgeConnectionError {
  return !!value && typeof value === 'object' && 'code' in value && 'message' in value
}
