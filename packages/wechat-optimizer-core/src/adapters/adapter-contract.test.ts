import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { resolveProjectAdapter } from '../adapter-registry'
import { Taro1WebpackAdapter, Taro2WebpackAdapter, Taro3WebpackAdapter } from './taro-webpack'
import { UniAppViteAdapter } from './uniapp-vite'
import { UniAppWebpackAdapter } from './uniapp-webpack'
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

it('detects a uni-app Vue 2 webpack project before the native WeChat fallback', () => {
  const root = fixture('uniapp-webpack')
  const project = { root, packageManager: 'npm' as const }
  const detection = UniAppWebpackAdapter.detect?.(project)

  expect(detection).toMatchObject({ confidence: 0.98 })
  expect(detection?.reasons.join(' ')).toMatch(/vue-cli-plugin-uni|webpack|uni-build/i)
  expect(UniAppWebpackAdapter.createPlan(project)).toMatchObject({
    adapterId: 'uniapp-webpack',
    stages: [
      { id: 'baseline', command: { executable: expect.stringMatching(/(?:^|[\\/])npm(?:\.cmd)?$/), args: ['run', 'build:prod'], shell: false }, environment: { WECHAT_OPTIMIZER_ENABLED: 'true', WECHAT_OPTIMIZER_MODE: 'analyze' } },
      { id: 'optimized', command: { executable: expect.stringMatching(/(?:^|[\\/])npm(?:\.cmd)?$/), args: ['run', 'build:prod'], shell: false }, environment: { WECHAT_OPTIMIZER_ENABLED: 'true', WECHAT_OPTIMIZER_MODE: 'optimize' } },
    ],
    metadata: { framework: 'uni-app', frameworkVersion: '^2.6.11', bundler: 'webpack', bundlerVersion: '4.46.0', bundlerMajor: 4, optimizerPluginEntry: '@kaitow/wechat-optimizer-webpack/webpack4' },
  })
  expect(resolveProjectAdapter({ project }).adapter?.id).toBe('uniapp-webpack')
})

it('detects uni-app webpack 5 and selects the webpack5 plugin entry', () => {
  const root = fixture('uniapp-webpack5')
  const project = { root, packageManager: 'npm' as const }

  expect(UniAppWebpackAdapter.detect?.(project)).toMatchObject({ confidence: 0.98 })
  expect(UniAppWebpackAdapter.createPlan(project)).toMatchObject({
    adapterId: 'uniapp-webpack',
    metadata: {
      bundler: 'webpack',
      bundlerVersion: '^5.102.1',
      bundlerMajor: 5,
      optimizerPluginEntry: '@kaitow/wechat-optimizer-webpack/webpack5',
    },
  })
  expect(resolveProjectAdapter({ project }).adapter?.id).toBe('uniapp-webpack')
})

it.each([
  { major: 1, adapter: Taro1WebpackAdapter, fixtureName: 'taro1-webpack', webpackMajor: 4, pluginEntry: '@kaitow/wechat-optimizer-webpack/webpack4' },
  { major: 2, adapter: Taro2WebpackAdapter, fixtureName: 'taro2-webpack', webpackMajor: 4, pluginEntry: '@kaitow/wechat-optimizer-webpack/webpack4' },
  { major: 3, adapter: Taro3WebpackAdapter, fixtureName: 'taro3-webpack', webpackMajor: 5, pluginEntry: '@kaitow/wechat-optimizer-webpack/webpack5' },
])('detects Taro $major before the native WeChat fallback', ({ major, adapter, fixtureName, webpackMajor, pluginEntry }) => {
  const root = fixture(fixtureName)
  const project = { root, packageManager: 'npm' as const }

  expect(adapter.detect?.(project)).toMatchObject({ confidence: 0.98 })
  expect(adapter.createPlan(project)).toMatchObject({
    adapterId: `taro${major}-webpack`,
    stages: [
      { id: 'baseline', command: { executable: expect.stringMatching(/(?:^|[\\/])npm(?:\.cmd)?$/), args: ['run', 'build:weapp'], shell: false } },
      { id: 'optimized', command: { executable: expect.stringMatching(/(?:^|[\\/])npm(?:\.cmd)?$/), args: ['run', 'build:weapp'], shell: false } },
    ],
    metadata: {
      framework: 'taro',
      frameworkMajor: major,
      bundlerMajor: webpackMajor,
      optimizerPluginEntry: pluginEntry,
    },
  })
  expect(resolveProjectAdapter({ project }).adapter?.id).toBe(`taro${major}-webpack`)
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
