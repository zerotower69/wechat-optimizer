import type { BridgeServer } from '@kaitow/wechat-optimizer-bridge'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { startBridgeServer } from '@kaitow/wechat-optimizer-bridge'
import { afterEach, expect, it } from 'vitest'
import { loadAnalysisBundle } from './analysis'
import { BridgeClient } from './bridge-client'

const roots: string[] = []
afterEach(() => roots.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true })))

function createFixtureWithReports(stages: Array<'before' | 'plan' | 'after'>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-inspector-analysis-'))
  roots.push(root)
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }))
  const reportDir = path.join(root, 'node_modules/.cache/zero-wechat-optimizer')
  fs.mkdirSync(reportDir, { recursive: true })
  for (const stage of stages) {
    fs.writeFileSync(
      path.join(reportDir, `dependency-graph.${stage}.json`),
      JSON.stringify({ stage, nodes: [{ id: 'src/index.ts' }], links: [], diagnostics: [] }),
    )
  }
  fs.writeFileSync(path.join(reportDir, 'strategy-decisions.json'), JSON.stringify([{ id: 'decision-1' }]))
  return root
}

async function authorize(bridge: BridgeServer): Promise<string> {
  const pending = await (await fetch(`${bridge.url}/api/authorization/request`, { method: 'POST' })).json() as { code: string }
  const session = await (await fetch(`${bridge.url}/api/authorization/confirm`, { method: 'POST', body: JSON.stringify({ code: pending.code }) })).json() as { token: string }
  return session.token
}

it('derives available stages from the object-shaped summary', async () => {
  const bridge = await startBridgeServer({ root: createFixtureWithReports(['before', 'after']), watch: false })
  try {
    const client = new BridgeClient({ baseUrl: bridge.url, token: await authorize(bridge) })
    const bundle = await loadAnalysisBundle(client, 'before')
    expect(bundle.availableStages).toEqual(['before', 'after'])
    expect(bundle.stage).toBe('before')
    expect(bundle.decisions).toHaveLength(1)
    expect(bundle.report).toBeDefined()
    client.close()
  }
  finally {
    await bridge.close()
  }
})

it('returns an empty stage list when no reports exist', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-inspector-analysis-'))
  roots.push(root)
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }))
  const bridge = await startBridgeServer({ root, watch: false })
  try {
    const client = new BridgeClient({ baseUrl: bridge.url, token: await authorize(bridge) })
    const bundle = await loadAnalysisBundle(client, 'plan')
    expect(bundle.availableStages).toEqual([])
    expect(bundle.report).toBeUndefined()
    client.close()
  }
  finally {
    await bridge.close()
  }
})
