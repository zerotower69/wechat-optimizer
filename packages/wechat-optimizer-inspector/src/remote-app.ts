import type { BridgeClientOptions, BridgeConnectionState, BridgeEvent } from './bridge-client'
import type { AppRoute, ResolvedRoute, RouteConnectionError } from './router'
import { BridgeClient } from './bridge-client'
import { toRouteError } from './error'
import { resolveRouteState } from './router'

export interface RemoteAppOptions extends Omit<BridgeClientOptions, 'onEvent' | 'onStateChange'> {
  baseUrl?: string
}

export interface RemoteAppSnapshot {
  route: AppRoute
  connection: BridgeConnectionState
  error?: RouteConnectionError
  manifestLoaded: boolean
  intent: AppRoute
}

export type LiveUpdateListener = (event: BridgeEvent) => void

export class RemoteInspectorApp {
  readonly client: BridgeClient
  private intent: AppRoute = '/'
  private manifestLoaded = false
  private error?: RouteConnectionError
  private connection: BridgeConnectionState = 'idle'
  private readonly listeners = new Set<LiveUpdateListener>()
  private readonly connectionListeners = new Set<(state: BridgeConnectionState) => void>()

  constructor(options: RemoteAppOptions = {}) {
    this.client = new BridgeClient({
      ...options,
      onEvent: event => this.handleEvent(event),
      onStateChange: (state) => {
        this.connection = state
        for (const listener of this.connectionListeners) listener(state)
      },
    })
  }

  get snapshot(): RemoteAppSnapshot {
    const resolved = this.resolve()
    return {
      route: resolved.route,
      connection: this.connection,
      error: resolved.error,
      manifestLoaded: this.manifestLoaded,
      intent: this.intent,
    }
  }

  async connect(baseUrl?: string): Promise<AppRoute> {
    if (baseUrl)
      this.client.baseUrl = baseUrl.replace(/\/$/, '')
    try {
      this.connection = 'connecting'
      await this.client.connect()
      await this.client.manifest()
      this.manifestLoaded = true
      this.error = undefined
    }
    catch (error) {
      this.manifestLoaded = false
      this.error = toRouteError(error)
      this.connection = 'failed'
    }
    return this.resolve().route
  }

  navigate(intent: AppRoute): AppRoute {
    this.intent = intent
    return this.resolve().route
  }

  retry(): Promise<AppRoute> {
    return this.connect()
  }

  onLiveUpdate(listener: LiveUpdateListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  onConnectionState(listener: (state: BridgeConnectionState) => void): () => void {
    this.connectionListeners.add(listener)
    return () => this.connectionListeners.delete(listener)
  }

  disconnect() {
    this.client.close()
    this.connection = 'idle'
    this.manifestLoaded = false
  }

  private handleEvent(event: BridgeEvent) {
    for (const listener of this.listeners) listener(event)
  }

  private resolve(): ResolvedRoute {
    return resolveRouteState({
      connection: this.connection,
      manifest: this.manifestLoaded,
      intent: this.intent,
      error: this.error,
    })
  }
}
