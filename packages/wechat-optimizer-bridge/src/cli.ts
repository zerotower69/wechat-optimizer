#!/usr/bin/env node
import { createRequire } from 'node:module'
import path from 'node:path'
import process from 'node:process'
import { listProjects, registerProject, removeProject, resolveRegisteredProject, useProject } from './project-registry'
import { startBridgeServer } from './server'

const require = createRequire(import.meta.url)
const packageVersion = require('../package.json').version as string

function printUsage() {
  console.log(`Usage:
  wechat-inspector web [options]
  wechat-inspector run [options]              Alias of web
  wechat-inspector project add <path>
  wechat-inspector project list
  wechat-inspector project use <projectId>
  wechat-inspector project remove <projectId> --confirm

Options:
  --project <projectId>  Use a registered project
  --project-root <path>  Mini Program project root (default: current directory)
  --host <host>          Bind host (default: 127.0.0.1)
  --port <port>          Bridge port (default: 4173)
  --allow-package-install  Allow dependency installation during analysis
  --no-auth                Skip the authorization code for loopback local development
  -h, --help             Show this help
  -v, --version          Show version`)
}

function getOption(name: string): string | undefined {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

async function run() {
  const projectId = getOption('--project')
  const projectRoot = projectId
    ? resolveRegisteredProject(projectId).root
    : path.resolve(getOption('--project-root') ?? process.cwd())
  const host = getOption('--host') ?? '127.0.0.1'
  const noAuth = process.argv.includes('--no-auth')
  if (noAuth && !['127.0.0.1', 'localhost', '::1'].includes(host))
    throw new Error('--no-auth is only allowed with a loopback --host (127.0.0.1, localhost, or ::1).')
  const portValue = getOption('--port')
  const port = portValue === undefined ? 4173 : Number(portValue)
  if (!Number.isInteger(port) || port < 0 || port > 65_535)
    throw new Error(`Invalid --port value: ${portValue}`)
  const bridge = await startBridgeServer({
    root: projectRoot,
    host,
    port,
    authorization: { enabled: !noAuth },
    dependency: { allowInstall: process.argv.includes('--allow-package-install') },
  })
  bridge.events.on('authorization.requested', (request: { code?: unknown, expiresAt?: unknown }) => {
    if (typeof request.code !== 'string')
      return
    const expiresAt = typeof request.expiresAt === 'number' ? request.expiresAt : Date.now()
    const expiresIn = Math.max(0, Math.round((expiresAt - Date.now()) / 60_000))
    console.log(`\nNew authorization code: ${request.code}  (one-time, expires in ~${expiresIn} minutes)\n`)
  })
  const pending = noAuth ? undefined : bridge.auth.request()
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
  console.log(`  Authorization:   ${pending ? `${pending.code}  (one-time, expires in ~${Math.max(0, Math.round((pending.expiresAt - Date.now()) / 60_000))} minutes)` : 'disabled (local development)'}`)
  console.log('')
  console.log(pending ? '在浏览器打开 Inspector UI 并输入上面的授权码，即可解锁报告与源码访问。' : '授权校验已跳过，仅建议用于绑定 127.0.0.1 的本地开发。')
  console.log('Press Ctrl+C to stop.')
  const shutdown = async () => {
    await bridge.close()
    process.exit(0)
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

const command = process.argv[2]
if (command === 'project') {
  const action = process.argv[3]
  try {
    if (action === '--help' || action === '-h' || !action) {
      console.log('Usage:\n  wechat-inspector project add <path>\n  wechat-inspector project list\n  wechat-inspector project use <projectId>\n  wechat-inspector project remove <projectId> --confirm')
    }
    else if (action === 'add') {
      console.log(JSON.stringify(registerProject(process.argv[4] ?? ''), null, 2))
    }
    else if (action === 'list') {
      console.table(listProjects())
    }
    else if (action === 'use') {
      console.log(JSON.stringify(useProject(process.argv[4] ?? ''), null, 2))
    }
    else if (action === 'remove') {
      console.log(JSON.stringify(removeProject(process.argv[4] ?? '', process.argv.includes('--confirm')), null, 2))
    }
    else {
      throw new Error('Usage: wechat-inspector project add <path> | list | use <projectId>')
    }
  }
  catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  }
}
else
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    printUsage()
  }
  else if (process.argv.includes('--version') || process.argv.includes('-v')) {
    console.log(packageVersion)
  }
  else if (command === 'web' || command === 'run') {
    run().catch((error) => {
      console.error(error instanceof Error ? error.message : String(error))
      process.exit(1)
    })
  }
  else {
    printUsage()
    process.exit(1)
  }
