import type { BridgeServer } from '@kaitow/wechat-optimizer-bridge'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { startBridgeServer } from '@kaitow/wechat-optimizer-bridge'
import { afterEach, expect, it, vi } from 'vitest'
import { BridgeClient } from './bridge-client'

const roots: string[] = []
afterEach(() => roots.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true })))

function createFixture(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-inspector-client-'))
  roots.push(root)
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0', dependencies: { vue: '^3.4.0' } }))
  fs.mkdirSync(path.join(root, 'src'), { recursive: true })
  fs.writeFileSync(path.join(root, 'src/index.ts'), 'export const value = 1')
  return root
}

async function authorize(bridge: BridgeServer): Promise<string> {
  const pending = bridge.auth.request()
  const session = await (await fetch(`${bridge.url}/api/authorization/confirm`, { method: 'POST', body: JSON.stringify({ code: pending.code }) })).json() as { token: string }
  return session.token
}

async function waitFor(condition: () => boolean, timeoutMs = 2_000): Promise<void> {
  const started = Date.now()
  while (!condition()) {
    if (Date.now() - started > timeoutMs)
      throw new Error('Timed out waiting for condition')
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

it('connects to a bridge and exposes its negotiated capabilities', async () => {
  const bridge = await startBridgeServer({ root: createFixture(), watch: false })
  try {
    const client = new BridgeClient({ baseUrl: bridge.url })
    const health = await client.health()
    expect(health.capabilities.sourceRead).toBe(true)
    expect(health.protocolVersion).toBe('1')
  }
  finally {
    await bridge.close()
  }
})

it('reconnects with the configured delays after websocket close', async () => {
  const server = net.createServer()
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const closedPort = (server.address() as net.AddressInfo).port
  await new Promise<void>(resolve => server.close(() => resolve()))
  const client = new BridgeClient({ baseUrl: `http://127.0.0.1:${closedPort}`, reconnectDelays: [1, 2] })
  client.handleClose()
  expect(client.state).toBe('reconnecting')
  await waitFor(() => client.state === 'failed')
  client.close()
})

it('completes the authorized handshake and receives live report events', async () => {
  const root = createFixture()
  fs.mkdirSync(path.join(root, 'node_modules/.cache/zero-wechat-optimizer'), { recursive: true })
  const bridge = await startBridgeServer({ root })
  const events: Array<Record<string, unknown>> = []
  const client = new BridgeClient({ baseUrl: bridge.url, onEvent: event => events.push(event) })
  try {
    client.setToken(await authorize(bridge))
    await client.connect()
    expect(client.state).toBe('connected')
    expect(client.capabilities?.sourceRead).toBe(true)
    const modal = await client.resolveSource('src/index.ts') as { resolved: boolean }
    expect(modal.resolved).toBe(true)
    fs.writeFileSync(path.join(root, 'node_modules/.cache/zero-wechat-optimizer/dependency-graph.after.json'), '{}')
    await waitFor(() => events.some(event => event.type === 'report.updated'))
    client.close()
  }
  finally {
    client.close()
    await bridge.close()
  }
})

it('keeps the session token in memory and gates secured endpoints on it', async () => {
  const bridge = await startBridgeServer({ root: createFixture(), watch: false })
  const client = new BridgeClient({ baseUrl: bridge.url })
  try {
    expect(client.hasToken()).toBe(false)
    await expect(client.config()).rejects.toMatchObject({ code: 'unauthorized' })
    const pending = bridge.auth.request()
    await client.authorize(pending.code)
    expect(client.hasToken()).toBe(true)
    const config = await client.config() as { config: unknown }
    expect(config.config).toBeDefined()
  }
  finally {
    client.close()
    await bridge.close()
  }
})

it('clears the token and reports invalid sessions after a protected request returns 401', async () => {
  const bridge = await startBridgeServer({ root: createFixture(), watch: false })
  let unauthorizedCount = 0
  const client = new BridgeClient({ baseUrl: bridge.url, onUnauthorized: () => unauthorizedCount += 1 })
  try {
    await client.authorize(bridge.auth.request().code)
    bridge.auth.revoke()
    await expect(client.status()).rejects.toMatchObject({ code: 'unauthorized', status: 401 })
    expect(client.hasToken()).toBe(false)
    expect(unauthorizedCount).toBe(1)
  }
  finally {
    client.close()
    await bridge.close()
  }
})

it('exposes the analysis lifecycle and project inspection through the client', async () => {
  const bridge = await startBridgeServer({ root: createFixture(), watch: false })
  const client = new BridgeClient({ baseUrl: bridge.url })
  try {
    await client.authorize(bridge.auth.request().code)
    expect((await client.inspect()).project).toBeDefined()
    expect(Array.isArray(await client.adapters())).toBe(true)
    expect((await client.status()).cache).toBeDefined()
    expect(await client.logs()).toBeDefined()
  }
  finally {
    client.close()
    await bridge.close()
  }
})

it('exposes project dependencies through the authorized client', async () => {
  const bridge = await startBridgeServer({ root: createFixture(), watch: false })
  const client = new BridgeClient({ baseUrl: bridge.url })
  try {
    await client.authorize(bridge.auth.request().code)
    const manifest = await client.dependencies()
    expect(manifest.dependencies[0]).toMatchObject({ name: 'vue', current: '^3.4.0' })
    expect(manifest.installEnabled).toBe(false)
    await expect(client.installDependency({ name: 'vue', version: '3.6.0', section: 'dependencies', confirmation: 'vue@3.6.0' })).rejects.toMatchObject({
      message: 'Restart Bridge with --allow-package-install to enable dependency installation.',
    })
  }
  finally {
    client.close()
    await bridge.close()
  }
})

it('requests peer compatibility for an encoded package and version', async () => {
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ name: '@scope/plugin', version: '2.0.0-beta.1', compatible: true, blocking: false, peers: [] })))
  const client = new BridgeClient({ baseUrl: 'http://bridge.test', token: 'token', fetch: fetcher as typeof fetch })
  await expect(client.dependencyCompatibility('@scope/plugin', '2.0.0-beta.1')).resolves.toMatchObject({ compatible: true })
  expect(fetcher).toHaveBeenCalledWith(
    'http://bridge.test/api/project/dependencies/compatibility/%40scope%2Fplugin/2.0.0-beta.1',
    expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer token' }) }),
  )
})

it('keeps globalThis as the receiver when using the default fetcher', async () => {
  const originalFetch = globalThis.fetch
  const calls: Array<{ receiver: unknown, url: string }> = []
  try {
    globalThis.fetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
      calls.push({ receiver: this, url: String(input) })
      return originalFetch.call(this, input, init)
    } as typeof globalThis.fetch

    const bridge = await startBridgeServer({ root: createFixture(), watch: false })
    try {
      const client = new BridgeClient({ baseUrl: bridge.url })
      await client.health()
      expect(calls.length).toBeGreaterThan(0)
      expect(calls[0].url).toBe(`${bridge.url}/api/health`)
      for (const call of calls) expect(call.receiver).toBe(globalThis)
      client.close()
    }
    finally {
      await bridge.close()
    }
  }
  finally {
    globalThis.fetch = originalFetch
  }
})
