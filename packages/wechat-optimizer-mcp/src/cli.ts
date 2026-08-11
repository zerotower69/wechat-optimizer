#!/usr/bin/env node
import path from 'node:path'
import process from 'node:process'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { startMcpHeartbeat } from './heartbeat'
import { createOptimizerMcpServer } from './server'

function getOption(name: string): string | undefined {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

async function main() {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log('Usage:\n  wechat-inspector-mcp [--project-root <path>]')
    return
  }
  const projectRoot = path.resolve(getOption('--project-root') ?? process.cwd())
  const server = createOptimizerMcpServer(projectRoot)
  const heartbeat = startMcpHeartbeat(projectRoot, {
    onError: error => console.error(`MCP heartbeat failed: ${error instanceof Error ? error.message : String(error)}`),
  })
  const shutdown = () => {
    heartbeat.stop()
    process.exit(0)
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
  process.once('exit', heartbeat.stop)
  try {
    await server.connect(new StdioServerTransport())
  }
  catch (error) {
    heartbeat.stop()
    throw error
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
