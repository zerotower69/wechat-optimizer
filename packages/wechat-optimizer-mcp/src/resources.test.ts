import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterEach, expect, it } from 'vitest'
import { createOptimizerMcpServer } from './server'

const roots: string[] = []
afterEach(() => {
  roots.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true }))
})

async function connect(root: string) {
  const server = createOptimizerMcpServer(root)
  const client = new Client({ name: 'resource-test', version: '1.0.0' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])
  return {
    client,
    close: async () => {
      await client.close()
      await server.close()
    },
  }
}

it('exposes current optimization context and shared project revision metadata', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-mcp-resources-'))
  roots.push(root)
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }))
  const { client, close } = await connect(root)
  try {
    const resources = await client.listResources()
    expect(resources.resources).toHaveLength(8)
    expect(resources.resources.map(resource => resource.name)).toContain('current-optimization-context')
    expect(new Set(resources.resources.map(resource => resource.uri.replace(/\/[^/]+$/, ''))).size).toBeGreaterThan(0)
  }
  finally {
    await close()
  }
})

it('keeps mutation tools disabled by default and gates Git separately', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-mcp-policy-'))
  roots.push(root)
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo' }))
  const readonly = await connect(root)
  try {
    expect((await readonly.client.listTools()).tools.map(tool => tool.name)).not.toContain('run_analysis')
  }
  finally {
    await readonly.close()
  }
  const mutations = await (async () => {
    const server = (await import('./server')).createOptimizerMcpServer(root, { mcp: { allowMutations: true } })
    const client = new Client({ name: 'mutation-test', version: '1.0.0' })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])
    return {
      client,
      close: async () => {
        await client.close()
        await server.close()
      },
    }
  })()
  try {
    const tools = await mutations.client.listTools()
    expect(tools.tools.map(tool => tool.name)).toContain('run_analysis')
    expect(tools.tools.map(tool => tool.name)).not.toContain('commit_decision_preview')
    expect(tools.tools.find(tool => tool.name === 'run_analysis')?.annotations?.readOnlyHint).toBe(false)
  }
  finally {
    await mutations.close()
  }
})
