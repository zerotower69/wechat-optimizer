import type { BridgeServer } from './server'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { startBridgeServer } from './server'

const roots: string[] = []
afterEach(() => roots.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true })))

function createFixture(files: Record<string, string> = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-bridge-ws-'))
  roots.push(root)
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }))
  for (const [relativePath, content] of Object.entries(files)) {
    const target = path.join(root, relativePath)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, content)
  }
  return root
}

function waitForOpen(socket: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.addEventListener('open', () => resolve(), { once: true })
    socket.addEventListener('error', () => reject(new Error('WebSocket connection failed')), { once: true })
  })
}

function nextMessage(socket: WebSocket, timeoutMs = 3_000): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for a WebSocket message')), timeoutMs)
    socket.addEventListener('message', (event) => {
      clearTimeout(timer)
      resolve(JSON.parse(String(event.data)) as Record<string, unknown>)
    }, { once: true })
  })
}

function nextMessageOfType(socket: WebSocket, type: string, timeoutMs = 3_000): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const listener = (event: MessageEvent) => {
      const message = JSON.parse(String(event.data)) as Record<string, unknown>
      if (message.type !== type)
        return
      clearTimeout(timer)
      socket.removeEventListener('message', listener)
      resolve(message)
    }
    timer = setTimeout(() => {
      socket.removeEventListener('message', listener)
      reject(new Error(`Timed out waiting for WebSocket message: ${type}`))
    }, timeoutMs)
    socket.addEventListener('message', listener)
  })
}

function waitForClose(socket: WebSocket, timeoutMs = 3_000): Promise<CloseEvent> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for WebSocket close')), timeoutMs)
    socket.addEventListener('close', (event) => {
      clearTimeout(timer)
      resolve(event as CloseEvent)
    }, { once: true })
  })
}

async function connect(bridge: BridgeServer): Promise<WebSocket> {
  const socket = new WebSocket(`${bridge.url.replace(/^http/, 'ws')}/source`)
  await waitForOpen(socket)
  return socket
}

async function authorize(bridge: BridgeServer): Promise<string> {
  const pending = bridge.auth.request()
  const session = await (await fetch(`${bridge.url}/api/authorization/confirm`, { method: 'POST', body: JSON.stringify({ code: pending.code }) })).json() as { token: string }
  return session.token
}

it('authenticates with hello and responds to application heartbeat', async () => {
  const bridge = await startBridgeServer({ root: createFixture() })
  try {
    const socket = await connect(bridge)
    const token = await authorize(bridge)
    socket.send(JSON.stringify({ type: 'hello', protocolVersion: '1', token, client: 'inspector-ui' }))
    expect(await nextMessage(socket)).toMatchObject({ type: 'ready', authorized: true, protocolVersion: '1' })
    socket.send(JSON.stringify({ type: 'ping', timestamp: 100 }))
    expect(await nextMessage(socket)).toMatchObject({ type: 'pong', timestamp: 100 })
    socket.close()
  }
  finally {
    await bridge.close()
  }
})

it('rejects hello frames without a valid token', async () => {
  const bridge = await startBridgeServer({ root: createFixture() })
  try {
    const socket = await connect(bridge)
    socket.send(JSON.stringify({ type: 'hello', token: 'invalid' }))
    expect(await nextMessage(socket)).toMatchObject({ type: 'error', authorized: false, error: { code: 'unauthorized' } })
    socket.close()
  }
  finally {
    await bridge.close()
  }
})

it('rejects source requests before hello authentication', async () => {
  const bridge = await startBridgeServer({ root: createFixture({ 'src/index.ts': 'export const value = 1' }) })
  try {
    const socket = await connect(bridge)
    socket.send(JSON.stringify({ type: 'source.read', requestId: 'req-1', path: 'src/index.ts' }))
    expect(await nextMessage(socket)).toMatchObject({ type: 'error', error: { code: 'unauthorized' } })
    socket.close()
  }
  finally {
    await bridge.close()
  }
})

it('answers authorized source.read requests with request ids and full payloads', async () => {
  const content = `export const padded = '${'x'.repeat(200)}'\n`
  const bridge = await startBridgeServer({ root: createFixture({ 'src/index.ts': content }) })
  try {
    const socket = await connect(bridge)
    socket.send(JSON.stringify({ type: 'hello', token: await authorize(bridge) }))
    expect(await nextMessage(socket)).toMatchObject({ type: 'ready', authorized: true })
    socket.send(JSON.stringify({ type: 'source.read', requestId: 'req-42', path: 'src/index.ts' }))
    const response = await nextMessage(socket)
    expect(response).toMatchObject({ type: 'response', requestId: 'req-42', ok: true })
    const payload = response.payload as { content: string, path: string }
    expect(payload.path).toBe('src/index.ts')
    expect(payload.content).toBe(content.replace(/\n$/, ''))
    expect(payload.content.length).toBeGreaterThan(125)
    socket.close()
  }
  finally {
    await bridge.close()
  }
})

it('closes an inactive socket after configured timeout', async () => {
  const bridge = await startBridgeServer({ root: createFixture(), heartbeat: { interval: 10, timeout: 30 } })
  try {
    const socket = await connect(bridge)
    const closed = waitForClose(socket)
    socket.send(JSON.stringify({ type: 'hello', token: await authorize(bridge) }))
    const event = await closed
    expect(event.code).toBe(4001)
  }
  finally {
    await bridge.close()
  }
})

it('broadcasts report.updated when the report cache changes', async () => {
  const root = createFixture()
  fs.mkdirSync(path.join(root, 'node_modules/.cache/zero-wechat-optimizer'), { recursive: true })
  const bridge = await startBridgeServer({ root })
  try {
    const socket = await connect(bridge)
    fs.writeFileSync(path.join(root, 'node_modules/.cache/zero-wechat-optimizer/dependency-graph.after.json'), '{}')
    expect(await nextMessageOfType(socket, 'report.updated')).toMatchObject({ type: 'report.updated' })
    socket.close()
  }
  finally {
    await bridge.close()
  }
})

it('broadcasts authorization.changed when a session is confirmed', async () => {
  const bridge = await startBridgeServer({ root: createFixture() })
  try {
    const socket = await connect(bridge)
    const incoming = nextMessage(socket)
    await authorize(bridge)
    expect(await incoming).toMatchObject({ type: 'authorization.changed', status: 'authorized' })
    socket.close()
  }
  finally {
    await bridge.close()
  }
})
