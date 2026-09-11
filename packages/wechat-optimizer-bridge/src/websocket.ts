import type { EventEmitter } from 'node:events'
import type { IncomingMessage, Server } from 'node:http'
import type { Socket } from 'node:net'
import type { AnalysisManager } from './analysis-orchestrator'
import type { AuthorizationManager } from './auth'
import type { EditorSpawn } from './editor'
import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { readSourceFile, resolveSourceLocation, SourceAccessError } from '@kaitow/wechat-optimizer-core'
import { EditorOpenError, openInEditor } from './editor'

export interface HeartbeatOptions { interval?: number, timeout?: number }

export interface BridgeWebSocketSourceOptions {
  allowRead?: readonly string[]
  allowOpen?: boolean
  maxFileSize?: number
}

export interface BridgeWebSocketOptions {
  auth: AuthorizationManager
  root?: string
  allowedOrigins?: readonly string[]
  heartbeat?: HeartbeatOptions
  source?: BridgeWebSocketSourceOptions
  events?: EventEmitter
  spawn?: EditorSpawn
  analysis?: AnalysisManager
}

export interface BridgeWebSocketServer {
  close: () => void
  broadcast: (type: string, payload?: Record<string, unknown>) => void
}

interface ConnectionState {
  socket: Socket
  origin?: string
  authorized: boolean
  buffer: Buffer
  fragmentOpcode?: number
  fragments: Buffer[]
  lastActivity: number
  closed: boolean
}

const WEBSOCKET_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

export function attachBridgeWebSocket(server: Server, options: BridgeWebSocketOptions): BridgeWebSocketServer {
  const connections = new Set<ConnectionState>()
  const interval = options.heartbeat?.interval ?? 15_000
  const timeout = options.heartbeat?.timeout ?? 45_000
  const timer = setInterval(() => {
    for (const state of connections) {
      if (Date.now() - state.lastActivity > timeout)
        closeWithCode(state, 4001, 'heartbeat-timeout')
    }
  }, Math.max(10, interval))
  timer.unref?.()

  const onAuthorizationChanged = (payload: Record<string, unknown>) => broadcast('authorization.changed', payload)
  options.events?.on('authorization.changed', onAuthorizationChanged)
  const onConfigGenerated = (payload: Record<string, unknown>) => broadcast('project.config.generated', { ...payload, type: 'project.config.generated' })
  options.events?.on('project.config.generated', onConfigGenerated)
  const onAnalysisEvent = (payload: Record<string, unknown>) => {
    const eventType = payload.type === 'started' ? 'analysis.started' : payload.type === 'state' ? 'analysis.stage.changed' : payload.type === 'log' ? 'analysis.log.appended' : payload.type === 'cache' ? 'analysis.cache.stale' : payload.status === 'succeeded' ? 'analysis.published' : payload.status === 'failed' || payload.status === 'cancelled' ? 'analysis.failed' : 'analysis.warning'
    broadcast(eventType, { ...payload, type: eventType })
  }
  options.analysis?.on('event', onAnalysisEvent)

  const onUpgrade = (request: IncomingMessage, socket: Socket) => {
    const origin = request.headers.origin
    if (request.url !== '/source' || (origin && !isAllowedOrigin(origin, options.allowedOrigins ?? ['http://localhost:*', 'http://127.0.0.1:*']))) {
      socket.destroy()
      return
    }
    const key = request.headers['sec-websocket-key']
    if (typeof key !== 'string') {
      socket.destroy()
      return
    }
    const accept = createHash('sha1').update(`${key}${WEBSOCKET_GUID}`).digest('base64')
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
    const state: ConnectionState = { socket, origin, authorized: false, buffer: Buffer.alloc(0), fragments: [], lastActivity: Date.now(), closed: false }
    connections.add(state)
    socket.on('data', (chunk: Buffer) => {
      state.lastActivity = Date.now()
      state.buffer = state.buffer.length === 0 ? chunk : Buffer.concat([state.buffer, chunk])
      drainFrames(state, options)
    })
    const cleanup = () => {
      state.closed = true
      connections.delete(state)
    }
    socket.on('close', cleanup)
    socket.on('error', cleanup)
  }
  server.on('upgrade', onUpgrade)

  function broadcast(type: string, payload: Record<string, unknown> = {}) {
    for (const state of connections) sendMessage(state, { type, ...payload })
  }

  return {
    close() {
      clearInterval(timer)
      server.off('upgrade', onUpgrade)
      options.events?.off('authorization.changed', onAuthorizationChanged)
      options.events?.off('project.config.generated', onConfigGenerated)
      options.analysis?.off('event', onAnalysisEvent)
      for (const state of connections) state.socket.destroy()
      connections.clear()
    },
    broadcast,
  }
}

function drainFrames(state: ConnectionState, options: BridgeWebSocketOptions) {
  while (!state.closed) {
    const parsed = takeFrame(state.buffer)
    if (!parsed)
      return
    state.buffer = parsed.rest
    handleFrame(state, { fin: parsed.fin, opcode: parsed.opcode, payload: parsed.payload }, options)
  }
}

function handleFrame(state: ConnectionState, frame: { fin: boolean, opcode: number, payload: Buffer }, options: BridgeWebSocketOptions) {
  if (frame.opcode === 0x8) {
    closeWithCode(state, frame.payload.length >= 2 ? frame.payload.readUInt16BE(0) : 1000, 'closed')
    return
  }
  if (frame.opcode === 0x9) {
    writeFrame(state, 0xA, frame.payload)
    return
  }
  if (frame.opcode === 0xA)
    return

  if (frame.opcode !== 0x0) {
    state.fragmentOpcode = frame.opcode
    state.fragments = [frame.payload]
  }
  else {
    state.fragments.push(frame.payload)
  }
  if (!frame.fin)
    return
  const message = Buffer.concat(state.fragments)
  state.fragments = []
  if (state.fragmentOpcode !== 0x1)
    return
  let value: unknown
  try {
    value = JSON.parse(message.toString('utf8'))
  }
  catch {
    return
  }
  handleMessage(state, value, options)
}

function handleMessage(state: ConnectionState, value: unknown, options: BridgeWebSocketOptions) {
  if (!value || typeof value !== 'object')
    return
  const message = value as Record<string, unknown>
  if (message.type === 'ping') {
    sendMessage(state, { type: 'pong', timestamp: message.timestamp })
    return
  }
  if (message.type === 'hello') {
    const token = typeof message.token === 'string' ? message.token : undefined
    state.authorized = options.auth.verify(token, state.origin)
    if (state.authorized) {
      sendMessage(state, { type: 'ready', authorized: true, protocolVersion: '1', heartbeat: { interval: options.heartbeat?.interval ?? 15_000, timeout: options.heartbeat?.timeout ?? 45_000 } })
    }
    else {
      sendMessage(state, { type: 'error', authorized: false, error: { code: 'unauthorized', message: 'The hello frame did not carry a valid Bridge token.' } })
    }
    return
  }
  if (!state.authorized) {
    sendMessage(state, { type: 'error', error: { code: 'unauthorized', message: 'Send a hello frame with a valid token first.' } })
    return
  }
  if (message.type === 'source.resolve' || message.type === 'source.read' || message.type === 'source.open') {
    handleSourceRequest(state, message, options)
    return
  }
  if (message.type === 'analysis.start') {
    if (!options.analysis)
      return sendMessage(state, { type: 'response', requestId: message.requestId, ok: false, error: { code: 'analysis-unavailable', message: 'Analysis is not configured.' } })
    return sendMessage(state, { type: 'response', requestId: message.requestId, ok: true, payload: options.analysis.start() })
  }
  if (message.type === 'analysis.status')
    return sendMessage(state, { type: 'response', requestId: message.requestId, ok: true, payload: { task: options.analysis?.status() ?? null, cache: options.analysis?.cache.getStatus(options.analysis.fingerprint) ?? { status: 'unknown' } } })
  if (message.type === 'analysis.cancel')
    return sendMessage(state, { type: 'response', requestId: message.requestId, ok: true, payload: { cancelled: options.analysis?.cancel() ?? false } })
  sendMessage(state, { type: 'error', requestId: message.requestId, error: { code: 'unsupported-message', message: `Unsupported message type: ${String(message.type)}` } })
}

function handleSourceRequest(state: ConnectionState, message: Record<string, unknown>, options: BridgeWebSocketOptions) {
  const requestId = typeof message.requestId === 'string' ? message.requestId : undefined
  const root = options.root
  if (!root) {
    sendMessage(state, { type: 'response', requestId, ok: false, error: { code: 'bridge-misconfigured', message: 'Bridge has no project root.' } })
    return
  }
  try {
    if (message.type === 'source.resolve') {
      const payload = resolveSourceLocation({ root, nodeId: typeof message.nodeId === 'string' ? message.nodeId : '', allowRead: options.source?.allowRead })
      sendMessage(state, { type: 'response', requestId, ok: true, payload })
      return
    }
    if (message.type === 'source.read') {
      const payload = readSourceFile({
        root,
        path: typeof message.path === 'string' ? message.path : '',
        startLine: typeof message.startLine === 'number' ? message.startLine : undefined,
        endLine: typeof message.endLine === 'number' ? message.endLine : undefined,
        allowRead: options.source?.allowRead,
        maxFileSize: options.source?.maxFileSize,
      })
      sendMessage(state, { type: 'response', requestId, ok: true, payload })
      return
    }
    if (options.source?.allowOpen === false) {
      sendMessage(state, { type: 'response', requestId, ok: false, error: { code: 'source-open-disabled', message: 'Opening files in the local editor is disabled for this Bridge.' } })
      return
    }
    openInEditor({
      root,
      path: typeof message.path === 'string' ? message.path : '',
      line: typeof message.line === 'number' ? message.line : undefined,
      column: typeof message.column === 'number' ? message.column : undefined,
      mode: message.mode === 'vscode' || message.mode === 'system' ? message.mode : 'preferred',
      allowRead: options.source?.allowRead,
      spawn: options.spawn,
    })
      .then(payload => sendMessage(state, { type: 'response', requestId, ok: true, payload }))
      .catch((error) => {
        const code = error instanceof SourceAccessError ? error.code : error instanceof EditorOpenError ? 'editor-unavailable' : 'source-open-failed'
        sendMessage(state, { type: 'response', requestId, ok: false, error: { code, message: error instanceof Error ? error.message : String(error) } })
      })
  }
  catch (error) {
    const code = error instanceof SourceAccessError ? error.code : 'source-request-failed'
    sendMessage(state, { type: 'response', requestId, ok: false, error: { code, message: error instanceof Error ? error.message : String(error) } })
  }
}

function sendMessage(state: ConnectionState, value: unknown) {
  writeFrame(state, 0x1, Buffer.from(JSON.stringify(value)))
}

function writeFrame(state: ConnectionState, opcode: number, payload: Buffer) {
  if (state.closed || state.socket.destroyed)
    return
  const length = payload.length
  let header: Buffer
  if (length < 126) {
    header = Buffer.from([0x80 | opcode, length])
  }
  else if (length < 65_536) {
    header = Buffer.alloc(4)
    header[0] = 0x80 | opcode
    header[1] = 126
    header.writeUInt16BE(length, 2)
  }
  else {
    header = Buffer.alloc(10)
    header[0] = 0x80 | opcode
    header[1] = 127
    header.writeBigUInt64BE(BigInt(length), 2)
  }
  state.socket.write(Buffer.concat([header, payload]))
}

function closeWithCode(state: ConnectionState, code: number, reason: string) {
  if (state.closed)
    return
  const reasonBuffer = Buffer.from(reason)
  const payload = Buffer.alloc(2 + reasonBuffer.length)
  payload.writeUInt16BE(code, 0)
  reasonBuffer.copy(payload, 2)
  writeFrame(state, 0x8, payload)
  state.closed = true
  state.socket.end()
}

interface ParsedFrame { fin: boolean, opcode: number, payload: Buffer, rest: Buffer }

function takeFrame(buffer: Buffer): ParsedFrame | undefined {
  if (buffer.length < 2)
    return undefined
  const fin = (buffer[0] & 0x80) !== 0
  const opcode = buffer[0] & 0x0F
  const masked = (buffer[1] & 0x80) !== 0
  let length = buffer[1] & 0x7F
  let headerSize = 2
  if (length === 126) {
    if (buffer.length < 4)
      return undefined
    length = buffer.readUInt16BE(2)
    headerSize = 4
  }
  else if (length === 127) {
    if (buffer.length < 10)
      return undefined
    const big = buffer.readBigUInt64BE(2)
    if (big > BigInt(Number.MAX_SAFE_INTEGER))
      return undefined
    length = Number(big)
    headerSize = 10
  }
  const maskSize = masked ? 4 : 0
  const total = headerSize + maskSize + length
  if (buffer.length < total)
    return undefined
  let payload = buffer.subarray(headerSize + maskSize, total)
  if (masked) {
    const mask = buffer.subarray(headerSize, headerSize + 4)
    const unmasked = Buffer.alloc(length)
    for (let index = 0; index < length; index++) unmasked[index] = payload[index] ^ mask[index % 4]
    payload = unmasked
  }
  else {
    payload = Buffer.from(payload)
  }
  return { fin, opcode, payload, rest: buffer.subarray(total) }
}

function isAllowedOrigin(origin: string, patterns: readonly string[]) {
  return patterns.some(pattern => new RegExp(`^${pattern.replace(/[|\\{}()[\]^$+?.]/g, '\\$&').split('*').join('.*')}$`).test(origin))
}
