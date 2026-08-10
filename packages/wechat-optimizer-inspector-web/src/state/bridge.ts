import type { BridgeAuthorizationStatus, BridgeCapabilities, BridgeConnectionState, BridgeEvent, RouteConnectionError } from '@zero/wechat-optimizer-inspector/client'
import {

  RemoteInspectorApp,

  toRouteError,
} from '@zero/wechat-optimizer-inspector/client'
import { reactive } from 'vue'

export type BridgePhase = 'booting' | 'gate' | 'connecting' | 'ready' | 'failed'

export interface BridgeState {
  baseUrl: string
  phase: BridgePhase
  connection: BridgeConnectionState
  authorization: BridgeAuthorizationStatus
  capabilities?: BridgeCapabilities
  error?: RouteConnectionError
  authError?: string
  pendingCode?: { expiresAt: number }
  liveCount: number
  lastLiveEvent?: BridgeEvent
  lastLiveAt?: number
}

export interface BridgeStoreOptions {
  baseUrl?: string
}

export function createBridgeStore(options: BridgeStoreOptions = {}) {
  const state = reactive<BridgeState>({
    baseUrl: options.baseUrl ?? defaultBaseUrl(),
    phase: 'booting',
    connection: 'idle',
    authorization: { status: 'revoked' },
    liveCount: 0,
  })

  let app: RemoteInspectorApp | undefined

  function ensureApp(): RemoteInspectorApp {
    if (!app) {
      app = new RemoteInspectorApp({ baseUrl: state.baseUrl })
      app.onLiveUpdate((event) => {
        state.liveCount += 1
        state.lastLiveEvent = event
        state.lastLiveAt = Date.now()
      })
      app.onConnectionState((connection) => {
        state.connection = connection
        if (connection === 'failed')
          state.phase = 'failed'
      })
    }
    return app
  }

  async function connect(): Promise<boolean> {
    const instance = ensureApp()
    state.phase = 'connecting'
    await instance.connect()
    const snapshot = instance.snapshot
    state.connection = snapshot.connection
    if (snapshot.connection === 'connected' && snapshot.manifestLoaded) {
      state.phase = 'ready'
      state.error = undefined
      return true
    }
    state.error = snapshot.error ?? { kind: 'network', message: 'Bridge 连接失败。' }
    if (state.error.kind === 'unauthorized') {
      instance.client.setToken(undefined)
      state.authorization = { status: 'revoked' }
      return connect()
    }
    else {
      state.phase = 'failed'
    }
    return false
  }

  async function init(): Promise<void> {
    state.phase = 'booting'
    state.error = undefined
    state.authError = undefined
    const instance = ensureApp()
    try {
      const health = await instance.client.health()
      state.authorization = health.authorization
      state.capabilities = health.capabilities
    }
    catch (error) {
      state.error = toRouteError(error)
      state.phase = 'failed'
      return
    }
    await connect()
  }

  async function authorize(code: string): Promise<boolean> {
    state.authError = undefined
    const instance = ensureApp()
    try {
      const session = await instance.client.authorize(code.trim())
      if (!session.token)
        throw new Error('Bridge 未返回会话 Token。')
      state.authorization = { status: 'authorized', expiresAt: session.expiresAt }
      return await connect()
    }
    catch (error) {
      state.authError = describeAuthError(error)
      return false
    }
  }

  async function requestNewCode(): Promise<boolean> {
    state.authError = undefined
    try {
      const response = await fetch(`${state.baseUrl}/api/authorization/request`, { method: 'POST' })
      if (!response.ok)
        throw new Error(`HTTP ${response.status}`)
      const body = await response.json() as { expiresAt?: number }
      state.pendingCode = { expiresAt: body.expiresAt ?? 0 }
      state.authorization = { status: 'pending', expiresAt: body.expiresAt }
      return true
    }
    catch (error) {
      state.authError = error instanceof Error ? error.message : '无法请求新的授权码。'
      return false
    }
  }

  function retry(): Promise<void> {
    return init()
  }

  function disconnect(): void {
    app?.disconnect()
    state.connection = 'idle'
    state.phase = 'booting'
  }

  async function setBaseUrl(value: string): Promise<void> {
    const baseUrl = normalizeBridgeUrl(value)
    app?.disconnect()
    app = undefined
    state.baseUrl = baseUrl
    state.connection = 'idle'
    state.authorization = { status: 'revoked' }
    state.capabilities = undefined
    state.pendingCode = undefined
    await init()
  }

  async function inspectProject(): Promise<Record<string, unknown>> {
    return ensureApp().client.inspect()
  }

  async function configSnapshot(): Promise<Record<string, unknown>> {
    return ensureApp().client.config() as Promise<Record<string, unknown>>
  }

  return { state, init, connect, authorize, requestNewCode, retry, disconnect, setBaseUrl, ensureApp, inspectProject, configSnapshot }
}

export type BridgeStore = ReturnType<typeof createBridgeStore>

function defaultBaseUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin)
    return window.location.origin
  return 'http://127.0.0.1:4173'
}

export function normalizeBridgeUrl(value: string): string {
  let parsed: URL
  try {
    parsed = new URL(value.trim())
  }
  catch {
    throw new Error('请输入有效的 Bridge HTTP 地址。')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
    throw new Error('Bridge 地址必须使用 HTTP 或 HTTPS。')
  if (parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.username || parsed.password) {
    throw new Error('Bridge 地址必须是 Origin，不能包含路径、参数或凭据。')
  }
  return parsed.origin
}

function describeAuthError(error: unknown): string {
  if (error && typeof error === 'object') {
    const status = (error as { status?: unknown }).status
    if (status === 401)
      return '授权码无效、已过期或尝试次数超限，请在 Bridge 终端获取新的授权码。'
    const message = (error as { message?: unknown }).message
    if (typeof message === 'string' && message)
      return message
  }
  return error instanceof Error ? error.message : '授权失败，请重试。'
}

let shared: BridgeStore | undefined

export function useBridge(): BridgeStore {
  if (!shared) {
    // The authorization token deliberately lives only in RemoteInspectorApp memory.
    shared = createBridgeStore()
  }
  return shared
}
