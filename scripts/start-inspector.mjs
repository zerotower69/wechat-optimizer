#!/usr/bin/env node
import { spawn } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const cliPath = path.join(workspaceRoot, 'packages/wechat-optimizer-bridge/dist/cli.mjs')
const child = spawn(process.execPath, [cliPath, 'run', ...process.argv.slice(2)], {
  cwd: workspaceRoot,
  stdio: 'inherit',
})

const forwardSignal = signal => child.kill(signal)
process.once('SIGINT', () => forwardSignal('SIGINT'))
process.once('SIGTERM', () => forwardSignal('SIGTERM'))
child.once('exit', (code, signal) => {
  if (signal)
    process.kill(process.pid, signal)
  else
    process.exit(code ?? 1)
})
