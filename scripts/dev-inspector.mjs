#!/usr/bin/env node
import { spawn } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const cliPath = path.join(workspaceRoot, 'packages/wechat-optimizer-bridge/dist/cli.mjs')
const packageManager = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
const bridgeArguments = ['run', ...process.argv.slice(2)]
const bridge = spawn(process.execPath, [cliPath, ...bridgeArguments], { cwd: workspaceRoot, stdio: 'inherit' })
const web = spawn(packageManager, ['--filter', '@kaitow/wechat-optimizer-inspector-web', 'dev'], {
  cwd: workspaceRoot,
  stdio: 'inherit',
  env: { ...process.env, INSPECTOR_WEB_BRIDGE: `http://127.0.0.1:${process.env.INSPECTOR_BRIDGE_PORT ?? '4173'}` },
})

let shuttingDown = false
function shutdown(code = 0) {
  if (shuttingDown)
    return
  shuttingDown = true
  bridge.kill('SIGTERM')
  web.kill('SIGTERM')
  setTimeout(() => process.exit(code), 250)
}
process.once('SIGINT', () => shutdown())
process.once('SIGTERM', () => shutdown())
bridge.once('exit', code => shutdown(code ?? 1))
web.once('exit', code => shutdown(code ?? 1))
