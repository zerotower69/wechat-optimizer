import type { BridgeClient } from './bridge-client'
import { describe, expect, it } from 'vitest'
import { openInLocalEditor, openSourceModal } from './source-modal'

function createClient(overrides: Partial<{ hasToken: boolean, resolveSource: (nodeId: string) => Promise<unknown>, readSource: (params: { path: string }) => Promise<unknown>, openSource: (params: unknown) => Promise<unknown>, capabilities: { sourceOpen: boolean } }>): BridgeClient {
  return {
    hasToken: () => overrides.hasToken ?? true,
    resolveSource: overrides.resolveSource ?? (async () => ({ resolved: false, reason: 'not-found' })),
    readSource: overrides.readSource ?? (async () => ({})),
    openSource: overrides.openSource ?? (async () => ({ opened: true })),
    capabilities: overrides.capabilities ?? { project: true, report: true, sourceRead: true, sourceOpen: true },
  } as unknown as BridgeClient
}

describe('openSourceModal', () => {
  it('asks for authorization before any source access', async () => {
    const state = await openSourceModal(createClient({ hasToken: false }), 'src/index.ts')
    expect(state.status).toBe('authorization-required')
  })

  it('keeps unresolved virtual modules as warnings', async () => {
    const state = await openSourceModal(createClient({ resolveSource: async () => ({ resolved: false, reason: 'virtual-module-unresolved' }) }), 'uniComponent://x')
    expect(state).toMatchObject({ status: 'unresolved', reason: 'virtual-module-unresolved' })
  })

  it('loads source content for resolved nodes', async () => {
    const client = createClient({
      resolveSource: async () => ({ resolved: true, location: { path: 'src/index.ts', line: 2 }, package: { name: 'demo', version: '1.0.0' } }),
      readSource: async () => ({ path: 'src/index.ts', content: 'export const value = 1', language: 'ts', lineCount: 1, size: 22 }),
    })
    const state = await openSourceModal(client, 'src/index.ts')
    expect(state).toMatchObject({ status: 'ready', location: { path: 'src/index.ts', line: 2 }, package: { name: 'demo', version: '1.0.0' }, content: { language: 'ts' } })
  })

  it('returns to the authorization flow when the token expired', async () => {
    const client = createClient({
      resolveSource: async () => {
        throw Object.assign(new Error('expired'), { code: 'unauthorized' })
      },
    })
    const state = await openSourceModal(client, 'src/index.ts')
    expect(state.status).toBe('authorization-required')
  })
})

describe('openInLocalEditor', () => {
  it('respects the bridge sourceOpen capability', async () => {
    const client = createClient({ capabilities: { sourceOpen: false } })
    const result = await openInLocalEditor(client, { nodeId: 'src/index.ts', location: { path: 'src/index.ts' } })
    expect(result.opened).toBe(false)
    expect(result.message).toContain('disabled')
  })

  it('reports the editor mode used to open the file', async () => {
    const client = createClient({ openSource: async () => ({ opened: true, mode: 'system', fallback: true }) })
    const result = await openInLocalEditor(client, { nodeId: 'src/index.ts', location: { path: 'src/index.ts' } })
    expect(result).toMatchObject({ opened: true, mode: 'system', fallback: true })
  })
})
