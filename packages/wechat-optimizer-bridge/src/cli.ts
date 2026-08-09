#!/usr/bin/env node
import path from 'node:path'
import process from 'node:process'
import { startBridgeServer } from './server'

function getOption(name: string): string | undefined {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

function collectOptions(name: string): string[] {
  const values: string[] = []
  process.argv.forEach((value, index) => {
    if (value === name && process.argv[index + 1])
      values.push(process.argv[index + 1])
  })
  return values
}

function printUsage() {
  console.log('Usage:\n  wechat-inspector run --project-root <path> [--host 127.0.0.1] [--port 4173] [--allowed-origin <pattern>] [--no-web]')
}

async function run() {
  const projectRoot = getOption('--project-root')
  if (!projectRoot) {
    printUsage()
    process.exit(1)
  }
  const host = getOption('--host') ?? '127.0.0.1'
  const portValue = getOption('--port') ?? '4173'
  const port = Number(portValue)
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    console.error(`Invalid --port value: ${portValue}`)
    process.exit(1)
  }
  const allowedOrigins = collectOptions('--allowed-origin')
  const bridge = await startBridgeServer({
    root: path.resolve(projectRoot),
    host,
    port,
    allowedOrigins: allowedOrigins.length > 0 ? allowedOrigins : undefined,
    web: process.argv.includes('--no-web') ? false : undefined,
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
  else {
    console.log('  Inspector UI:    未构建（运行 pnpm --filter @zero/wechat-optimizer-inspector-web build 后可用）')
  }
  console.log(`  Project root:    ${path.resolve(projectRoot)}`)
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
