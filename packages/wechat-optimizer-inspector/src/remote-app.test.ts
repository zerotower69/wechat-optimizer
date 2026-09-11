import type { BridgeServer } from '@kaitow/wechat-optimizer-bridge'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { startBridgeServer } from '@kaitow/wechat-optimizer-bridge'
import { afterEach, expect, it } from 'vitest'
import { RemoteInspectorApp } from './remote-app'

const roots: string[] = []
afterEach(() => roots.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true })))

function createFixture(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-inspector-app-'))
  roots.push(root)
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }))
  return root
}

async function authorize(bridge: BridgeServer): Promise<string> {
  const pending = bridge.auth.request()
  const session = await (await fetch(`${bridge.url}/api/authorization/confirm`, { method: 'POST', body: JSON.stringify({ code: pending.code }) })).json() as { token: string }
  return session.token
}

it('connects to a bridge, loads the manifest, and navigates to analysis', async () => {
  const bridge = await startBridgeServer({ root: createFixture(), watch: false })
  const app = new RemoteInspectorApp({ baseUrl: bridge.url })
  try {
    app.client.setToken(await authorize(bridge))
    expect(await app.connect()).toBe('/')
    expect(app.snapshot).toMatchObject({ route: '/', connection: 'connected', manifestLoaded: true })
    expect(app.navigate('/analysis')).toBe('/analysis')
    expect(app.snapshot.route).toBe('/analysis')
  }
  finally {
    app.disconnect()
    await bridge.close()
  }
})

it('loads read-only routes without an authorization token', async () => {
  const bridge = await startBridgeServer({ root: createFixture(), watch: false })
  const app = new RemoteInspectorApp({ baseUrl: bridge.url })
  try {
    expect(app.client.hasToken()).toBe(false)
    expect(await app.connect()).toBe('/')
    expect(app.snapshot).toMatchObject({ connection: 'connected', manifestLoaded: true })
    expect(app.navigate('/analysis')).toBe('/analysis')
  }
  finally {
    app.disconnect()
    await bridge.close()
  }
})

it('routes to the error page when the bridge is unreachable', async () => {
  const server = net.createServer()
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const closedPort = (server.address() as net.AddressInfo).port
  await new Promise<void>(resolve => server.close(() => resolve()))
  const app = new RemoteInspectorApp({ baseUrl: `http://127.0.0.1:${closedPort}` })
  expect(await app.connect()).toBe('/error')
  const snapshot = app.snapshot
  expect(snapshot.error?.kind).toBe('connection-refused')
  expect(snapshot.connection).toBe('failed')
  app.disconnect()
})

it('notifies live update listeners with change summaries only', async () => {
  const root = createFixture()
  fs.mkdirSync(path.join(root, 'node_modules/.cache/zero-wechat-optimizer'), { recursive: true })
  const bridge = await startBridgeServer({ root })
  const events: Array<Record<string, unknown>> = []
  const app = new RemoteInspectorApp({ baseUrl: bridge.url })
  try {
    app.client.setToken(await authorize(bridge))
    app.onLiveUpdate(event => events.push(event))
    await app.connect()
    fs.writeFileSync(path.join(root, 'node_modules/.cache/zero-wechat-optimizer/dependency-graph.after.json'), '{}')
    const started = Date.now()
    while (!events.some(event => event.type === 'report.updated' && event.file.endsWith('dependency-graph.after.json'))) {
      // 只断言事件送达，不断言时延；workspace 全量并发测试时 fs.watch 事件可能明显变慢。
      if (Date.now() - started > 10_000)
        throw new Error('Timed out waiting for the live update')
      await new Promise(resolve => setTimeout(resolve, 5))
    }
    const event = events.find(value => value.type === 'report.updated' && value.file.endsWith('dependency-graph.after.json'))
    expect(event?.file).toBe('node_modules/.cache/zero-wechat-optimizer/dependency-graph.after.json')
  }
  finally {
    app.disconnect()
    await bridge.close()
  }
})
