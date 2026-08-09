import { createHash } from 'node:crypto'
import type { IncomingMessage, Server } from 'node:http'
import type { Socket } from 'node:net'
import type { AuthorizationManager } from './auth'

export interface HeartbeatOptions { interval?: number; timeout?: number }
export interface BridgeWebSocketOptions { auth: AuthorizationManager; allowedOrigins?: readonly string[]; heartbeat?: HeartbeatOptions }
export interface BridgeWebSocketServer { close(): void; broadcast(type: string, payload?: Record<string, unknown>): void }

export function attachBridgeWebSocket(server: Server, options: BridgeWebSocketOptions): BridgeWebSocketServer {
  const sockets = new Set<Socket>()
  const activity = new WeakMap<Socket, number>()
  const timeout = options.heartbeat?.timeout ?? 45_000
  const interval = setInterval(() => { for (const socket of sockets) if (Date.now() - (activity.get(socket) ?? 0) > timeout) closeSocket(socket, 4001, 'heartbeat-timeout') }, Math.max(10, options.heartbeat?.interval ?? 15_000))
  const onUpgrade = (request: IncomingMessage, socket: Socket) => {
    const origin = request.headers.origin
    if (request.url !== '/source' || (origin && !isAllowedOrigin(origin, options.allowedOrigins ?? ['http://localhost:*', 'http://127.0.0.1:*']))) return socket.destroy()
    const key = request.headers['sec-websocket-key']
    if (typeof key !== 'string') return socket.destroy()
    const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
    sockets.add(socket); activity.set(socket, Date.now())
    socket.on('data', (buffer: Buffer) => { activity.set(socket, Date.now()); for (const message of decodeFrames(buffer)) handleMessage(socket, message, origin, options.auth) })
    socket.on('close', () => sockets.delete(socket)); socket.on('error', () => sockets.delete(socket))
  }
  server.on('upgrade', onUpgrade)
  return { close() { clearInterval(interval); server.off('upgrade', onUpgrade); for (const socket of sockets) socket.destroy(); sockets.clear() }, broadcast(type, payload = {}) { for (const socket of sockets) send(socket, { type, ...payload }) } }
}

function handleMessage(socket: Socket, message: unknown, origin: string | undefined, auth: AuthorizationManager) {
  if (!message || typeof message !== 'object') return
  const value = message as Record<string, unknown>
  if (value.type === 'ping') return send(socket, { type: 'pong', timestamp: value.timestamp })
  if (value.type === 'hello') {
    const authorized = auth.verify(typeof value.token === 'string' ? value.token : undefined, origin)
    return send(socket, { type: authorized ? 'ready' : 'error', authorized, protocolVersion: '1' })
  }
}

function decodeFrames(buffer: Buffer): unknown[] {
  const values: unknown[] = []; let offset = 0
  while (offset + 2 <= buffer.length) {
    const length = buffer[offset + 1] & 0x7f; const masked = (buffer[offset + 1] & 0x80) !== 0
    if (length > 125 || !masked || offset + 6 + length > buffer.length) break
    const mask = buffer.subarray(offset + 2, offset + 6); const data = Buffer.alloc(length)
    for (let index = 0; index < length; index++) data[index] = buffer[offset + 6 + index] ^ mask[index % 4]
    try { values.push(JSON.parse(data.toString('utf8'))) } catch { /* ignore invalid messages */ }
    offset += 6 + length
  }
  return values
}
function send(socket: Socket, value: unknown) { const data = Buffer.from(JSON.stringify(value)); if (data.length > 125) return; socket.write(Buffer.concat([Buffer.from([0x81, data.length]), data])) }
function closeSocket(socket: Socket, code: number, reason: string) { const reasonBuffer = Buffer.from(reason); const frame = Buffer.alloc(4 + reasonBuffer.length); frame[0] = 0x88; frame[1] = 2 + reasonBuffer.length; frame.writeUInt16BE(code, 2); reasonBuffer.copy(frame, 4); socket.end(frame) }
function isAllowedOrigin(origin: string, patterns: readonly string[]) { return patterns.some(pattern => new RegExp(`^${pattern.replace(/[|\\{}()[\]^$+?.]/g, '\\$&').replaceAll('*', '.*')}$`).test(origin)) }
