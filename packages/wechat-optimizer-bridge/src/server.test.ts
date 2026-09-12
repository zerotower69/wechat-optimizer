import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { startBridgeServer } from './server'

const roots: string[] = []
afterEach(async () => {
  roots.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true }))
})
it('rejects untrusted origins and returns relative project metadata', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-bridge-'))
  roots.push(root)
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }))
  const bridge = await startBridgeServer({ root })
  try {
    expect(bridge.storage.database).toMatch(/state\.sqlite$/)
    expect(bridge.storage.runs).toMatch(/[\\/]runs$/)
    expect((await fetch(`${bridge.url}/api/health`, { headers: { Origin: 'https://evil.example' } })).status).toBe(403)
    const data = await (await fetch(`${bridge.url}/api/project/manifest`)).json() as { project: { root: string, version: string } }
    expect(data.project).toEqual(expect.objectContaining({ root: '.', version: '1.0.0' }))
  }
  finally {
    await bridge.close()
  }
})
