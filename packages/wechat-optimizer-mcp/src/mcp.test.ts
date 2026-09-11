import type { EditorSpawn } from '@kaitow/wechat-optimizer-core'
import type { OptimizerMcpServerOptions } from './server'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterEach, describe, expect, it } from 'vitest'
import { createOptimizerMcpServer } from './server'

const roots: string[] = []
afterEach(() => roots.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true })))

const afterReport = {
  stage: 'after',
  nodes: [
    { id: 'src/main.ts', scope: 'main', isEntry: true },
    { id: 'swiper-module', scope: 'node-modules', nodeModulePackage: 'swiper' },
    { id: 'pages-client/index.ts', scope: 'subpackages', subpackageRoot: 'pages-client', isEntry: true },
  ],
  links: [
    { source: 'src/main.ts', target: 'swiper-module', type: 'static' },
    { source: 'swiper-module', target: 'pages-client/index.ts', type: 'static' },
  ],
}

const beforeReport = {
  stage: 'before',
  nodes: [{ id: 'src/main.ts', scope: 'main' }, { id: 'swiper-module', scope: 'node-modules', nodeModulePackage: 'swiper' }, { id: 'pages-client/index.ts', scope: 'subpackages', subpackageRoot: 'pages-client' }],
  links: [{ source: 'src/main.ts', target: 'swiper-module', type: 'static' }],
}

const strategyDecisions = [
  { strategyName: 'shared', id: 'decision-1', packageName: 'swiper', result: { chunk: 'pages-client' } },
  { strategyName: 'copy', id: 'decision-2', packageName: 'lodash', result: { conflict: { type: 'multi-subpackage', message: 'conflict' } } },
]

function createFixture(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-mcp-server-'))
  roots.push(root)
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }))
  fs.writeFileSync(path.join(root, 'pages.json'), JSON.stringify({ pages: [{ path: 'pages/index/index' }], subPackages: [{ root: 'pages-client' }] }))
  fs.mkdirSync(path.join(root, 'pages-client'), { recursive: true })
  fs.writeFileSync(path.join(root, 'pages-client/package.json'), JSON.stringify({ name: 'pages-client', version: '0.1.0' }))
  fs.mkdirSync(path.join(root, 'src'), { recursive: true })
  fs.writeFileSync(path.join(root, 'src/main.ts'), 'export const main = true')
  const cacheDir = path.join(root, 'node_modules/.cache/zero-wechat-optimizer')
  fs.mkdirSync(cacheDir, { recursive: true })
  fs.writeFileSync(path.join(cacheDir, 'dependency-graph.before.json'), JSON.stringify(beforeReport))
  fs.writeFileSync(path.join(cacheDir, 'dependency-graph.after.json'), JSON.stringify(afterReport))
  fs.writeFileSync(path.join(cacheDir, 'strategy-decisions.json'), JSON.stringify(strategyDecisions))
  fs.writeFileSync(path.join(cacheDir, 'wechat-size.before.json'), JSON.stringify({ totals: { size: 100, fileCount: 2 }, packages: [] }))
  fs.writeFileSync(path.join(cacheDir, 'wechat-size.after.json'), JSON.stringify({ totals: { size: 80, fileCount: 2 }, packages: [] }))
  return root
}

function createFakeSpawn(calls: string[]): EditorSpawn {
  return (command, args) => {
    calls.push(`${command} ${args.join(' ')}`)
    const handlers: { error?: (error: Error) => void, spawn?: () => void } = {}
    queueMicrotask(() => handlers.spawn?.())
    return {
      once(event: 'error' | 'spawn', listener: (error?: Error) => void) {
        if (event === 'error')
          handlers.error = listener
        else handlers.spawn = listener as () => void
        return undefined
      },
      unref() {},
    }
  }
}

async function connectMcp(root: string, options: OptimizerMcpServerOptions = {}) {
  const server = createOptimizerMcpServer(root, options)
  const client = new Client({ name: 'test-client', version: '1.0.0' })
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

function parseToolResult(result: Awaited<ReturnType<Client['callTool']>>) {
  const content = result.content as Array<{ type: string, text: string }>
  return JSON.parse(content[0].text) as Record<string, unknown>
}

describe('createOptimizerMcpServer', () => {
  it('registers project, source, package, config, and diagnostics tools', async () => {
    const { client, close } = await connectMcp(createFixture())
    try {
      const tools = await client.listTools()
      expect(tools.tools.map(tool => tool.name)).toEqual(expect.arrayContaining([
        'inspect_project_manifest',
        'resolve_source_location',
        'read_source_file',
        'open_source_file',
        'inspect_package_manifest',
        'inspect_optimizer_config',
        'inspect_diagnostics',
      ]))
    }
    finally {
      await close()
    }
  })

  it('retains the existing graph and comparison tools with read-only annotations', async () => {
    const { client, close } = await connectMcp(createFixture())
    try {
      const tools = await client.listTools()
      const names = tools.tools.map(tool => tool.name)
      expect(names).toEqual(expect.arrayContaining([
        'inspect_dependency_graph',
        'compare_optimization_stages',
        'find_cross_subpackage_references',
        'get_strategy_decisions',
      ]))
      for (const tool of tools.tools) {
        if (tool.name === 'open_source_file') {
          expect(tool.annotations?.readOnlyHint).toBe(false)
        }
        else {
          expect(tool.annotations?.readOnlyHint).toBe(true)
        }
        expect(tool.annotations?.destructiveHint).toBe(false)
      }
      expect(names).not.toContain('run_analysis')
    }
    finally {
      await close()
    }
  })

  it('labels default size comparisons as estimated rather than official', async () => {
    const { client, close } = await connectMcp(createFixture())
    try {
      const comparison = parseToolResult(await client.callTool({ name: 'compare_optimization_stages', arguments: {} }))
      expect(comparison.measurement).toBe('estimated')
      expect(comparison.claim).toBe('static-estimate-only')
    }
    finally {
      await close()
    }
  })

  it('answers project, decision, and source queries from Core data', async () => {
    const { client, close } = await connectMcp(createFixture())
    try {
      const manifest = parseToolResult(await client.callTool({ name: 'inspect_project_manifest', arguments: {} }))
      expect((manifest.project as Record<string, unknown>).name).toBe('demo')

      const decisions = parseToolResult(await client.callTool({ name: 'get_strategy_decisions', arguments: { status: 'conflict' } }))
      expect(decisions).toHaveLength(1)
      expect((decisions as unknown as Array<Record<string, unknown>>)[0].packageName).toBe('lodash')

      const resolved = parseToolResult(await client.callTool({ name: 'resolve_source_location', arguments: { nodeId: 'src/main.ts' } }))
      expect(resolved.resolved).toBe(true)

      const source = parseToolResult(await client.callTool({ name: 'read_source_file', arguments: { path: 'src/main.ts' } }))
      expect(source.content).toBe('export const main = true')

      const cross = parseToolResult(await client.callTool({ name: 'find_cross_subpackage_references', arguments: {} }))
      expect(Array.isArray(cross)).toBe(true)
      expect((cross as unknown as Array<Record<string, unknown>>)[0]).toMatchObject({ source: 'swiper-module', target: 'pages-client/index.ts', targetSubpackage: 'pages-client' })
    }
    finally {
      await close()
    }
  })

  it('gates open_source_file on source.allowOpen', async () => {
    const disabled = await connectMcp(createFixture(), { source: { allowOpen: false } })
    try {
      const result = await disabled.client.callTool({ name: 'open_source_file', arguments: { path: 'src/main.ts' } })
      expect(result.isError).toBe(true)
    }
    finally {
      await disabled.close()
    }
    const calls: string[] = []
    const enabled = await connectMcp(createFixture(), { spawn: createFakeSpawn(calls) })
    try {
      const result = parseToolResult(await enabled.client.callTool({ name: 'open_source_file', arguments: { path: 'src/main.ts', line: 1 } }))
      expect(result.opened).toBe(true)
      expect(calls[0]).toContain('--goto')
    }
    finally {
      await enabled.close()
    }
  })

  it('exposes legacy report resources plus project resources and the diagnosis prompt', async () => {
    const root = createFixture()
    const { client, close } = await connectMcp(root)
    try {
      const buildId = path.basename(root)
      const resources = await client.listResources()
      const uris = resources.resources.map(resource => resource.uri)
      expect(uris).toEqual(expect.arrayContaining([
        `optimizer://reports/${buildId}/before`,
        `optimizer://reports/${buildId}/after`,
        `optimizer://reports/${buildId}/summary`,
        `optimizer://project/${buildId}/manifest`,
        `optimizer://project/${buildId}/config`,
        `optimizer://project/${buildId}/diagnostics`,
      ]))
      const after = await client.readResource({ uri: `optimizer://reports/${buildId}/after` })
      expect(JSON.parse(String(after.contents[0].text))).toMatchObject({ stage: 'after' })
      const prompts = await client.listPrompts()
      expect(prompts.prompts.map(prompt => prompt.name)).toContain('diagnose_subpackage_optimization')
    }
    finally {
      await close()
    }
  })

  it('merges configuration, metadata, and report diagnostics', async () => {
    const { client, close } = await connectMcp(createFixture())
    try {
      const diagnostics = parseToolResult(await client.callTool({ name: 'inspect_diagnostics', arguments: { level: 'warning' } }))
      const kinds = (diagnostics as unknown as Array<Record<string, unknown>>).map(item => item.kind)
      expect(kinds).toContain('configuration')
    }
    finally {
      await close()
    }
  })
})
