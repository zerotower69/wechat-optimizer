#!/usr/bin/env node
import path from 'node:path'
import process from 'node:process'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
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
  await server.connect(new StdioServerTransport())
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
