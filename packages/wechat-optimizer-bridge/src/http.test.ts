import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { startBridgeServer } from './server'

const roots: string[] = []
afterEach(() => roots.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true })))
it('requires a one-time authorization code before source access', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-bridge-'))
  roots.push(root)
  fs.mkdirSync(path.join(root, 'src'))
  fs.writeFileSync(path.join(root, 'src/index.ts'), 'export {}')
  const bridge = await startBridgeServer({ root })
  try {
    expect((await fetch(`${bridge.url}/api/source/read?path=src/index.ts`)).status).toBe(401)
    const pending = bridge.auth.request()
    const session = await (await fetch(`${bridge.url}/api/authorization/confirm`, { method: 'POST', body: JSON.stringify({ code: pending.code }) })).json() as { token: string }
    expect((await fetch(`${bridge.url}/api/source/read?path=src/index.ts`, { headers: { Authorization: `Bearer ${session.token}` } })).status).toBe(200)
  }
  finally {
    await bridge.close()
  }
})

it('mounts the complete MCP endpoint and reports it available', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-bridge-mcp-'))
  roots.push(root)
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'bridge-mcp-fixture', version: '1.0.0' }))
  fs.writeFileSync(path.join(root, 'pages.json'), JSON.stringify({ pages: [{ path: 'pages/index/index' }] }))
  const bridge = await startBridgeServer({ root, watch: false, web: false })
  try {
    const discovery = await (await fetch(`${bridge.url}/mcp`)).json() as { tools: Array<{ name: string }> }
    expect(discovery.tools.map(tool => tool.name)).toEqual(expect.arrayContaining([
      'inspect_dependency_graph',
      'inspect_current_optimization_context',
      'get_packaging_optimization_guidance',
    ]))
    const health = await (await fetch(`${bridge.url}/api/health`)).json() as { mcp: { status: string } }
    expect(health.mcp.status).toBe('available')
    expect(bridge.mcp?.url).toBe(`${bridge.url}/mcp`)
  }
  finally {
    await bridge.close()
  }
})
