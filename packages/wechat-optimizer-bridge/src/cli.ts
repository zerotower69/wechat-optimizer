#!/usr/bin/env node
import path from 'node:path'
import process from 'node:process'
import { startBridgeServer } from './server'

function printUsage() {
  console.log('Usage:\n  wechat-inspector run [--project-root <path>] [--host <host>] [--port <port>] [--allow-package-install]')
}

function getOption(name: string): string | undefined {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

async function run() {
  const projectRoot = path.resolve(getOption('--project-root') ?? process.cwd())
  const portValue = getOption('--port')
  const port = portValue === undefined ? 4173 : Number(portValue)
  if (!Number.isInteger(port) || port < 0 || port > 65_535)
    throw new Error(`Invalid --port value: ${portValue}`)
  const bridge = await startBridgeServer({
    root: projectRoot,
    host: getOption('--host') ?? '127.0.0.1',
    port,
    dependency: { allowInstall: process.argv.includes('--allow-package-install') },
  })
  bridge.events.on('authorization.requested', (request: { code?: unknown, expiresAt?: unknown }) => {
    if (typeof request.code !== 'string')
      return
    const expiresAt = typeof request.expiresAt === 'number' ? request.expiresAt : Date.now()
    const expiresIn = Math.max(0, Math.round((expiresAt - Date.now()) / 60_000))
    console.log(`\nNew authorization code: ${request.code}  (one-time, expires in ~${expiresIn} minutes)\n`)
  })
  const pending = bridge.auth.request()
  const expiresIn = Math.max(0, Math.round((pending.expiresAt - Date.now()) / 60_000))
  console.log('')
  console.log('wechat-inspector is running.')
  console.log(`  Bridge URL:      ${bridge.url}`)
  console.log(`  WebSocket:       ${bridge.url.replace(/^http/, 'ws')}/source`)
  if (bridge.web) {
    console.log(`  Inspector UI:    ${bridge.url}  (Vue Inspector, 在浏览器中打开)`)
  }
  if (bridge.mcp) {
    console.log(`  MCP endpoint:    ${bridge.mcp.url}`)
  }
  else {
    console.log('  Inspector UI:    未构建（运行 pnpm --filter @kaitow/wechat-optimizer-inspector-web build 后可用）')
  }
  console.log(`  Project root:    ${projectRoot}`)
  console.log(`  Package install: ${process.argv.includes('--allow-package-install') ? 'enabled' : 'disabled (use --allow-package-install)'}`)
  console.log(`  Authorization:   ${pending.code}  (one-time, expires in ~${expiresIn} minutes)`)
  console.log('')
  console.log('在浏览器打开 Inspector UI 并输入上面的授权码，即可解锁报告与源码访问。')
  console.log('Press Ctrl+C to stop.')
  const shutdown = async () => {
    await bridge.close()
    process.exit(0)
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

if (process.argv[2] === 'run') {
  run().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  })
}
else {
  printUsage()
  process.exit(1)
}
