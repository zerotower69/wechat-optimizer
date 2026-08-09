export type InspectorRoute = '/' | '/analysis' | '/error'
export interface InspectorRouteState { route: InspectorRoute; error?: { code: string; message: string } }
export function resolveInspectorRoute(pathname: string, connected: boolean, error?: InspectorRouteState['error']): InspectorRouteState { if (!connected && pathname !== '/error') return { route: '/error', error: error ?? { code: 'bridge-unavailable', message: 'Unable to connect to the local optimizer Bridge.' } }; return { route: pathname === '/analysis' || pathname === '/error' ? pathname : '/' , error } }
