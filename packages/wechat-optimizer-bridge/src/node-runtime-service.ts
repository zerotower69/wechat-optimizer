import type { ProjectNodeRuntime } from '@kaitow/wechat-optimizer-core'
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { resolveProjectNodeRuntime } from '@kaitow/wechat-optimizer-core'

export type NodeInstallRunner = (shell: string, args: readonly string[], environment: NodeJS.ProcessEnv) => Promise<void>

export class NodeRuntimeServiceError extends Error {
  constructor(readonly code: 'nvm-not-installed' | 'node-version-invalid' | 'node-install-failed', message: string) {
    super(message)
  }
}

export function inspectNodeRuntime(root: string): ProjectNodeRuntime {
  return resolveProjectNodeRuntime(root)
}

export async function configureNodeRuntime(options: {
  root: string
  version: string
  install?: boolean
  run?: NodeInstallRunner
}): Promise<ProjectNodeRuntime> {
  const version = normalizeRequestedVersion(options.version)
  if (!version)
    throw new NodeRuntimeServiceError('node-version-invalid', 'Node 版本必须是 14、14.21 或 14.21.3 这类格式。')

  const current = resolveProjectNodeRuntime(options.root)
  if (!current.nvmInstalled)
    throw new NodeRuntimeServiceError('nvm-not-installed', `未检测到 NVM：${path.join(current.nvmDirectory, 'nvm.sh')}`)

  const matchingInstalled = current.installedVersions.some(installed => matchesRequestedVersion(installed, version))
  if (!matchingInstalled) {
    if (options.install !== true)
      throw new NodeRuntimeServiceError('node-install-failed', `Node ${version} 尚未通过 NVM 安装。`)
    const nvmScript = path.join(current.nvmDirectory, 'nvm.sh')
    const command = `. ${shellQuote(nvmScript)} && nvm install ${shellQuote(version)}`
    try {
      await (options.run ?? runInstall)('/bin/bash', ['-lc', command], { ...process.env, NVM_DIR: current.nvmDirectory })
    }
    catch (error) {
      throw new NodeRuntimeServiceError('node-install-failed', error instanceof Error ? error.message : `Node ${version} 安装失败。`)
    }
  }

  fs.writeFileSync(path.join(options.root, '.nvmrc'), `v${version}\n`, 'utf8')
  return resolveProjectNodeRuntime(options.root)
}

function normalizeRequestedVersion(value: string): string | undefined {
  const trimmed = value.trim().replace(/^v/, '')
  return /^\d+(?:\.\d+){0,2}$/.test(trimmed) ? trimmed : undefined
}

function matchesRequestedVersion(installed: string, requested: string): boolean {
  return installed === requested || installed.startsWith(`${requested}.`)
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'"'"'`)}'`
}

function runInstall(shell: string, args: readonly string[], environment: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(shell, [...args], { env: environment, timeout: 20 * 60_000 }, (error, _stdout, stderr) => {
      if (!error)
        return resolve()
      reject(new Error(stderr.trim() || error.message))
    })
  })
}
