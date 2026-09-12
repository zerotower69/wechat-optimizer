import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const originalEnvironment = {
  VITE_ROOT_DIR: process.env.VITE_ROOT_DIR,
  UNI_INPUT_DIR: process.env.UNI_INPUT_DIR,
  UNI_OUTPUT_DIR: process.env.UNI_OUTPUT_DIR,
  UNI_PLATFORM: process.env.UNI_PLATFORM,
}
const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wechat-optimizer-public-api-'))

// 使用最小 Uni 项目夹具，验证启用优化器时缺少配置会报错。
fs.writeFileSync(path.join(fixtureRoot, 'manifest.json'), '{}')
fs.writeFileSync(path.join(fixtureRoot, 'pages.json'), JSON.stringify({ pages: [{ path: 'pages/index/index' }] }))

beforeAll(() => {
  process.env.VITE_ROOT_DIR = fixtureRoot
  process.env.UNI_INPUT_DIR = fixtureRoot
  process.env.UNI_OUTPUT_DIR = path.join(fixtureRoot, 'dist')
  process.env.UNI_PLATFORM = 'mp-weixin'
})

afterAll(() => {
  for (const [key, value] of Object.entries(originalEnvironment)) {
    if (value === undefined)
      delete process.env[key as keyof typeof originalEnvironment]
    else
      process.env[key as keyof typeof originalEnvironment] = value
  }
  fs.rmSync(fixtureRoot, { recursive: true, force: true })
})

describe('public package API', () => {
  it('exports the plugin and strategy factory', () => {
    return import('./index').then(({ default: Optimization, createStrategy }) => {
      expect(typeof Optimization).toBe('function')
      expect(typeof createStrategy).toBe('function')
    })
  })

  it('does not execute optimization when enabled is false', () => {
    return import('./index').then(({ default: Optimization }) => {
      expect(Optimization({ enabled: false })).toEqual([])
    })
  })

  it('requires a configured adapter ID when optimization is enabled', () => {
    return import('./index').then(({ default: Optimization }) => {
      const missingConfig = path.join(fixtureRoot, 'missing.inspector.config.ts')
      expect(() => Optimization({ configFile: missingConfig })).toThrow(/configure a supported adapter ID/i)
    })
  })

  it('rejects an input directory that only shares the root prefix', async () => {
    const siblingRoot = `${fixtureRoot}-sibling`
    process.env.UNI_INPUT_DIR = siblingRoot
    const { getUniInputDir } = await import('./constants')
    expect(() => getUniInputDir()).toThrow(/inside `VITE_ROOT_DIR`/i)
    process.env.UNI_INPUT_DIR = fixtureRoot
  })
})
