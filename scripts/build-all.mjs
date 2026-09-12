#!/usr/bin/env node

import { execFileSync } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const defaultDemoDirectory = path.resolve(workspaceRoot, '../../弘茂工程/hongmao-mini-sdk/apps/demo-miniapp')
const demoDirectory = path.resolve(process.env.DEMO_APP_DIR ?? defaultDemoDirectory)
const packageManager = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'

execFileSync(packageManager, ['exec', 'turbo', 'run', 'build'], {
  cwd: workspaceRoot,
  stdio: 'inherit',
})
execFileSync(packageManager, ['run', 'build:mp-weixin'], {
  cwd: demoDirectory,
  stdio: 'inherit',
})
