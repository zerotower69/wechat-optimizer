#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { createVisualizationHtml, createVisualizationModel, loadOptimizerReports, startVisualizationServer, summarizeOptimizerReports } from './index'

function getOption(name: string) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

function printUsage() {
  console.log('Usage:\n  wechat-inspector-legacy summary\n  wechat-inspector-legacy visualize [--output <file>]\n  wechat-inspector-legacy run [--host <host>] [--port <port>]\n  wechat-inspector-legacy mcp')
}

function getPort() {
  const value = getOption('--port')
  if (value === undefined)
    return 4173
  const port = Number(value)
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new Error(`Invalid --port value: ${value}`)
  }
  return port
}

async function main() {
  const command = process.argv[2]
  if (!['summary', 'visualize', 'run', 'mcp'].includes(command)) {
    printUsage()
    process.exitCode = 1
    return
  }
  const reportDir = process.cwd()
  if (command === 'mcp') {
    console.error('The Inspector MCP server moved to @kaitow/wechat-optimizer-mcp.')
    console.error(`Run \`npx wechat-inspector-mcp --project-root ${reportDir}\` instead.`)
    process.exitCode = 1
    return
  }
  if (command === 'run') {
    const server = await startVisualizationServer({
      reportDir,
      host: getOption('--host'),
      port: getPort(),
    })
    console.log(`Visualization available at ${server.url}`)
    console.log('Note: this is the legacy static report server. For source mapping, authorization, and live updates, run `npx wechat-inspector run --project-root <path>` and connect the online Inspector UI.')
    return
  }
  const reports = loadOptimizerReports(reportDir)
  if (command === 'summary') {
    console.log(JSON.stringify(summarizeOptimizerReports(reports), null, 2))
    return
  }

  const output = path.resolve(getOption('--output') ?? 'zero-wechat-optimizer-report.html')
  fs.mkdirSync(path.dirname(output), { recursive: true })
  fs.writeFileSync(output, createVisualizationHtml(createVisualizationModel(reports)), 'utf8')
  console.log(`Visualization written to ${output}`)
}

main().catch((error) => {
  console.error(`[bundle-optimizer-inspector] ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
