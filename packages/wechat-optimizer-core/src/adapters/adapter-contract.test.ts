import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { UniAppViteAdapter } from './uniapp-vite'
import { WechatNativeAdapter } from './wechat-native'

const fixture = (name: string) => fileURLToPath(new URL(`../../../wechat-optimizer-bridge/test/fixtures/${name}`, import.meta.url))

it('detects a uni-app Vite project and creates safe two-stage plans', () => {
  const root = fixture('uniapp-vite')
  const project = { root }
  const detection = UniAppViteAdapter.detect?.(project)
  expect(detection).toMatchObject({ confidence: expect.any(Number) })
  expect(detection?.reasons.join(' ')).toMatch(/vite\.config|@dcloudio\/vite-plugin-uni/i)
  expect(UniAppViteAdapter.createPlan(project)).toMatchObject({
    adapterId: 'uniapp-vite',
    stages: [
      { id: 'baseline', outputDirectory: 'dist/build/mp-weixin', command: { args: ['build', '-p', 'mp-weixin'], shell: false }, environment: { ZERO_WECHAT_OPTIMIZER: 'false' } },
      { id: 'optimized', outputDirectory: 'dist/build/mp-weixin', command: { args: ['build', '-p', 'mp-weixin'], shell: false }, environment: { ZERO_WECHAT_OPTIMIZER: 'true' } },
    ],
  })
})

it('detects native WeChat projects and reports missing build settings', () => {
  const root = fixture('wechat-native')
  const detection = WechatNativeAdapter.detect?.({ root })
  expect(detection).toMatchObject({ confidence: expect.any(Number) })
  expect(detection?.reasons.join(' ')).toMatch(/appid|miniprogramRoot/i)
  expect(detection?.diagnostics).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: 'adapter-settings-missing', level: 'warning' }),
  ]))
})
