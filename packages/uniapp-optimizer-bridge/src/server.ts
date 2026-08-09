import { createServer } from 'node:http'
import { AuthorizationManager, type AuthorizationOptions } from './auth'
import { createBridgeHttpHandler, type BridgeHttpOptions } from './http'
import { attachBridgeWebSocket } from './websocket'

export interface StartBridgeOptions extends Omit<BridgeHttpOptions, 'auth'> { host?: string; port?: number; authorization?: Omit<AuthorizationOptions, 'projectRoot'>; heartbeat?: { interval?: number; timeout?: number } }
export interface BridgeServer { url: string; port: number; auth: AuthorizationManager; close: () => Promise<void> }
export async function startBridgeServer(options: StartBridgeOptions): Promise<BridgeServer> {
  const auth = new AuthorizationManager({ projectRoot: options.root, ...options.authorization })
  const server = createServer(createBridgeHttpHandler({ ...options, auth }))
  const websocket = attachBridgeWebSocket(server, { auth, allowedOrigins: options.allowedOrigins, heartbeat: options.heartbeat })
  const host = options.host ?? '127.0.0.1'
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(options.port ?? 0, host, () => { server.off('error', reject); resolve() }) })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Unable to resolve Bridge address')
  return { url: `http://${host}:${address.port}`, port: address.port, auth, close: () => { websocket.close(); return new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())) } }
}
