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
