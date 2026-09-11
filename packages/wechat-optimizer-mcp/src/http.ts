import type { IncomingMessage, ServerResponse } from 'node:http'
import type { OptimizerMcpServerOptions } from './server'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { createOptimizerMcpServer } from './server'

export interface OptimizerMcpHttpHandler {
  handle: (request: IncomingMessage, response: ServerResponse) => Promise<boolean>
}

export function createOptimizerMcpHttpHandler(
  projectRoot: string,
  options: OptimizerMcpServerOptions = {},
): OptimizerMcpHttpHandler {
  let discovery: Promise<Record<string, unknown>> | undefined

  const discover = () => {
    discovery ??= discoverCapabilities(projectRoot, options)
    return discovery
  }

  return {
    async handle(request, response) {
      const url = new URL(request.url ?? '/', 'http://bridge.local')
      if (url.pathname !== '/mcp')
        return false

      response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, MCP-Protocol-Version, MCP-Session-Id')
      response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      if (request.method === 'OPTIONS') {
        response.writeHead(204).end()
        return true
      }
      if (request.method === 'GET') {
        const capabilities = await discover()
        response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
        response.end(JSON.stringify(capabilities))
        return true
      }
      if (request.method !== 'POST') {
        sendProtocolError(response, 405, -32000, 'Method not allowed.')
        return true
      }

      const server = createOptimizerMcpServer(projectRoot, options)
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      })
      response.once('close', () => {
        void transport.close()
        void server.close()
      })
      try {
        await server.connect(transport)
        await transport.handleRequest(request, response)
      }
      catch (error) {
        if (!response.headersSent)
          sendProtocolError(response, 500, -32603, error instanceof Error ? error.message : 'Internal MCP error')
      }
      return true
    },
  }
}

async function discoverCapabilities(projectRoot: string, options: OptimizerMcpServerOptions): Promise<Record<string, unknown>> {
  const server = createOptimizerMcpServer(projectRoot, options)
  const client = new Client({ name: 'wechat-inspector-mcp-discovery', version: '1.0.0' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])
    const [tools, resources, prompts] = await Promise.all([
      client.listTools(),
      client.listResources(),
      client.listPrompts(),
    ])
    return {
      service: '@kaitow/wechat-optimizer-mcp',
      transport: 'streamable-http',
      endpoint: '/mcp',
      instructions: 'MCP clients should connect to this URL and use tools/list before tools/call.',
      tools: tools.tools,
      resources: resources.resources,
      prompts: prompts.prompts,
    }
  }
  finally {
    await client.close()
    await server.close()
  }
}

function sendProtocolError(response: ServerResponse, status: number, code: number, message: string): void {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify({ jsonrpc: '2.0', error: { code, message }, id: null }))
}
