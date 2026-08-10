export type AppRoute = '/' | '/inspect' | '/loading' | '/analysis' | '/result' | '/error'

export type RouteConnectionState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'failed'

export interface RouteConnectionError {
  kind: 'connection-refused' | 'network' | 'unauthorized' | 'protocol' | 'bridge-error'
  message: string
  status?: number
}

export interface ResolveRouteInput {
  connection: RouteConnectionState
  manifest?: boolean
  intent?: AppRoute
  error?: RouteConnectionError
}

export interface ResolvedRoute {
  route: AppRoute
  error?: RouteConnectionError
}

export function resolveRoute(input: ResolveRouteInput): AppRoute {
  return resolveRouteState(input).route
}

export function resolveRouteState(input: ResolveRouteInput): ResolvedRoute {
  if (input.connection === 'failed') {
    return { route: '/error', error: input.error ?? { kind: 'network', message: 'Bridge connection failed.' } }
  }
  if (input.intent === '/error') {
    return { route: '/error', error: input.error }
  }
  if ((input.intent === '/inspect' || input.intent === '/analysis' || input.intent === '/loading' || input.intent === '/result') && input.connection === 'connected' && input.manifest) {
    return { route: '/analysis' }
  }
  return { route: '/' }
}
