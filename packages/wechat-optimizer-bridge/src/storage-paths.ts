import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import pathWin32 from 'node:path/win32'
import process from 'node:process'

export interface StoragePathEnvironment {
  platform?: NodeJS.Platform
  homeDir?: string
  env?: NodeJS.ProcessEnv
}

export interface BridgeStoragePaths {
  root: string
  database: string
  runs: string
  logs: string
  config: string
}

export interface RemoveBridgeStorageOptions {
  confirm: boolean
  removeConfig?: boolean
}

const applicationName = 'ZeroWechatOptimizer'

export function resolveUserDataDirectory(options: StoragePathEnvironment = {}): string {
  const platform = options.platform ?? process.platform
  const environment = options.env ?? process.env
  const homeDir = options.homeDir ?? os.homedir()
  const join = platform === 'win32' ? pathWin32.join : path.join

  if (platform === 'win32')
    return join(environment.APPDATA || join(homeDir, 'AppData', 'Roaming'), applicationName)
  if (platform === 'darwin')
    return join(homeDir, 'Library', 'Application Support', applicationName)

  return join(environment.XDG_DATA_HOME || join(homeDir, '.local', 'share'), applicationName)
}

export function resolveBridgeStoragePaths(options: StoragePathEnvironment = {}): BridgeStoragePaths {
  const root = resolveUserDataDirectory(options)
  return {
    root,
    database: path.join(root, 'state.sqlite'),
    runs: path.join(root, 'runs'),
    logs: path.join(root, 'logs'),
    config: path.join(root, 'config.json'),
  }
}

export function removeBridgeStorage(paths: BridgeStoragePaths, options: RemoveBridgeStorageOptions): void {
  if (!options.confirm)
    throw new Error('Storage removal requires explicit confirmation')
  if (!isSafeStorageRoot(paths.root))
    throw new Error(`Refusing to remove unsafe storage root: ${paths.root}`)

  fs.rmSync(paths.runs, { recursive: true, force: true })
  fs.rmSync(paths.logs, { recursive: true, force: true })
  fs.rmSync(paths.database, { force: true })
  if (options.removeConfig)
    fs.rmSync(paths.config, { force: true })
}

function isSafeStorageRoot(root: string): boolean {
  const normalized = path.resolve(root)
  return path.basename(normalized) === applicationName
    && normalized !== path.parse(normalized).root
    && normalized.length > applicationName.length + 1
}
