import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { removeBridgeStorage, resolveBridgeStoragePaths, resolveUserDataDirectory } from './storage-paths'

const roots: string[] = []
afterEach(() => roots.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true })))

describe('bridge storage paths', () => {
  it('uses the Windows roaming application data directory', () => {
    expect(resolveUserDataDirectory({
      platform: 'win32',
      homeDir: 'C:\\Users\\dev',
      env: {},
    })).toBe('C:\\Users\\dev\\AppData\\Roaming\\ZeroWechatOptimizer')
  })

  it('honors explicit Windows APPDATA and Linux XDG data directories', () => {
    expect(resolveUserDataDirectory({
      platform: 'win32',
      homeDir: 'C:\\Users\\dev',
      env: { APPDATA: 'D:\\AppData\\Roaming' },
    })).toBe('D:\\AppData\\Roaming\\ZeroWechatOptimizer')
    expect(resolveUserDataDirectory({
      platform: 'linux',
      homeDir: '/home/dev',
      env: { XDG_DATA_HOME: '/var/lib/user-data' },
    })).toBe('/var/lib/user-data/ZeroWechatOptimizer')
  })

  it('exposes stable database and report paths', () => {
    expect(resolveBridgeStoragePaths({ platform: 'darwin', homeDir: '/Users/dev', env: {} })).toEqual({
      root: '/Users/dev/Library/Application Support/ZeroWechatOptimizer',
      database: '/Users/dev/Library/Application Support/ZeroWechatOptimizer/state.sqlite',
      runs: '/Users/dev/Library/Application Support/ZeroWechatOptimizer/runs',
      logs: '/Users/dev/Library/Application Support/ZeroWechatOptimizer/logs',
      config: '/Users/dev/Library/Application Support/ZeroWechatOptimizer/config.json',
    })
  })

  it('removes only user-level data after explicit confirmation', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-storage-'))
    roots.push(root)
    const paths = resolveBridgeStoragePaths({ platform: 'linux', homeDir: root, env: {} })
    fs.mkdirSync(paths.runs, { recursive: true })
    fs.mkdirSync(paths.logs, { recursive: true })
    fs.writeFileSync(paths.database, 'db')
    fs.writeFileSync(paths.config, '{}')
    removeBridgeStorage(paths, { confirm: true })
    expect(fs.existsSync(paths.root)).toBe(true)
    expect(fs.existsSync(paths.database)).toBe(false)
    expect(fs.existsSync(paths.runs)).toBe(false)
    expect(fs.existsSync(paths.logs)).toBe(false)
    expect(fs.existsSync(paths.config)).toBe(true)
    removeBridgeStorage(paths, { confirm: true, removeConfig: true })
    expect(fs.existsSync(paths.config)).toBe(false)
  })

  it('refuses unconfirmed or unsafe removal', () => {
    const paths = resolveBridgeStoragePaths({ platform: 'linux', homeDir: '/home/dev', env: {} })
    expect(() => removeBridgeStorage(paths, { confirm: false })).toThrow(/explicit confirmation/)
    expect(() => removeBridgeStorage({ ...paths, root: '/tmp' }, { confirm: true })).toThrow(/unsafe storage root/)
  })
})
