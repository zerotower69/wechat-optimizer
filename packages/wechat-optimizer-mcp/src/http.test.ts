import fs from 'node:fs'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, describe, expect, it } from 'vitest'
import { createOptimizerMcpHttpHandler } from './http'

const roots: string[] = []

afterEach(() => roots.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true })))

function createProject(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wechat-optimizer-mcp-http-'))
  roots.push(root)
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'mcp-fixture', version: '1.0.0' }))
  fs.writeFileSync(path.join(root, 'pages.json'), JSON.stringify({ pages: [{ path: 'pages/index/index' }] }))
  fs.writeFileSync(path.join(root, 'inspector.config.mjs'), 'export default { optimizer: { chunkPriority: "optimizer" } }')
  return root
}

async function startHttpMcp(root: string) {
  const handler = createOptimizerMcpHttpHandler(root)
  const server = createServer((request, response) => {
    void handler.handle(request, response)
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string')
    throw new Error('Unable to resolve MCP test server address.')
  return {
    url: `http://127.0.0.1:${address.port}/mcp`,
    close: () => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
  }
}

describe('hTTP MCP endpoint', () => {
  it('lists the complete discovery surface over GET', async () => {
    const service = await startHttpMcp(createProject())
    try {
      const response = await fetch(service.url)
      const discovery = await response.json() as { tools: Array<{ name: string }>, resources: Array<{ name: string }>, prompts: Array<{ name: string }> }
      const tools = discovery.tools.map(tool => tool.name)
      expect(response.status).toBe(200)
      expect(tools).toEqual(expect.arrayContaining([
        'inspect_dependency_graph',
        'inspect_optimizer_config',
        'inspect_current_optimization_context',
        'get_packaging_optimization_guidance',
        'inspect_project_manifest',
        'read_source_file',
      ]))
      expect(discovery.resources.map(resource => resource.name)).toContain('current-optimization-context')
      expect(discovery.prompts.map(prompt => prompt.name)).toContain('update_config_and_optimize_packaging')
    }
    finally {
      await service.close()
    }
  })

  it('supports initialize, tools/list, and tools/call through Streamable HTTP', async () => {
    const service = await startHttpMcp(createProject())
    const client = new Client({ name: 'wechat-optimizer-mcp-test', version: '1.0.0' })
    try {
      await client.connect(new StreamableHTTPClientTransport(new URL(service.url)))
      const tools = await client.listTools()
      expect(tools.tools.map(tool => tool.name)).toContain('inspect_current_optimization_context')
      const result = await client.callTool({ name: 'get_packaging_optimization_guidance', arguments: {} })
      const content = result.content[0]
      expect(content?.type).toBe('text')
      expect(content && content.type === 'text' ? content.text : '').toContain('supportedConfigSections')
    }
    finally {
      await client.close()
      await service.close()
    }
  })
})
