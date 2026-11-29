import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ParseOptions } from '../common/ParseOptions'
import { virtualComponentPath } from '../utils/uniapp'
import { SubPackagesOptimization } from './subpackages-optimization'

const temporaryDirectories: string[] = []
const originalEnvironment = {
  VITE_ROOT_DIR: process.env.VITE_ROOT_DIR,
  UNI_INPUT_DIR: process.env.UNI_INPUT_DIR,
  UNI_OUTPUT_DIR: process.env.UNI_OUTPUT_DIR,
  UNI_PLATFORM: process.env.UNI_PLATFORM,
}

afterEach(() => {
  for (const [key, value] of Object.entries(originalEnvironment)) {
    if (value === undefined)
      delete process.env[key as keyof typeof originalEnvironment]
    else
      process.env[key as keyof typeof originalEnvironment] = value
  }
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

interface FakeModuleInfo {
  importers: string[]
  isEntry: boolean
}

/**
 * packageSplit 判包安全回归（2026-11-28 psychology-mp 实测 13 处跨包同步引用）：
 *
 * uni-app 的 manualChunks 只把「入口可达」的 node_modules 模块并入 common/vendor，
 * 对 .json 模块返回 undefined。packageSplit 在此基础上接管归属，此时必须保证：
 *
 * 1. 虚拟 uniPage:// / uniComponent:// 入口按 payload 源文件路径归属分包，
 *    否则所有 importer 闭包都含「主包入口」，分包判定永远不成立（moved=0）。
 * 2. importer 闭包含主包的分包内模块（src/<分包>/node_modules/**）必须留在
 *    common/vendor，绝不能按源码路径 clearId 落进分包目录 —— 微信禁止主包
 *    同步 require 分包，启动即报 "module ... is not defined"。
 */
describe('packageSplit source fallback safety', () => {
  it('keeps main-referenced subpackage JSON in common/vendor and moves subpackage-only modules', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'uniapp-packagesplit-'))
    temporaryDirectories.push(root)
    const inputDir = path.join(root, 'src')
    const outputDir = path.join(root, 'dist')
    fs.mkdirSync(inputDir, { recursive: true })
    fs.mkdirSync(outputDir, { recursive: true })
    fs.writeFileSync(path.join(inputDir, 'manifest.json'), JSON.stringify({
      'mp-weixin': { optimization: { subPackages: true } },
    }))
    fs.writeFileSync(path.join(inputDir, 'pages.json'), JSON.stringify({
      pages: [{ path: 'pages/index/index' }],
      subPackages: [{ root: 'pages-homepage', pages: [{ path: 'pages/index' }] }],
    }))
    process.env.VITE_ROOT_DIR = root
    process.env.UNI_INPUT_DIR = inputDir
    process.env.UNI_OUTPUT_DIR = outputDir
    process.env.UNI_PLATFORM = 'mp-weixin'

    const pkgDir = path.join(inputDir, 'pages-homepage/node_modules/pkg')
    const enJson = path.join(pkgDir, 'i18n/en.json')
    const zhJson = path.join(pkgDir, 'i18n/zh.json')
    const i18nIndex = path.join(pkgDir, 'i18n/index.js')
    const component = path.join(pkgDir, 'component.vue')
    const componentScript = `${component}?vue&type=script&setup=true&lang.ts`
    const componentEntry = virtualComponentPath(component)
    const mainUtil = path.join(inputDir, 'utils/track.ts')
    const mainEntry = path.join(inputDir, 'main.ts')

    // 仅被分包引用的 json：i18n/index 的另一个消费方是分包组件私有模块
    const subOnlyModule = path.join(pkgDir, 'sub-only.js')

    const modules: Record<string, FakeModuleInfo> = {
      [enJson]: { importers: [i18nIndex], isEntry: false },
      [zhJson]: { importers: [subOnlyModule], isEntry: false },
      [subOnlyModule]: { importers: [componentScript], isEntry: false },
      [i18nIndex]: { importers: [componentScript, mainUtil], isEntry: false },
      [componentScript]: { importers: [component], isEntry: false },
      [component]: { importers: [componentEntry], isEntry: false },
      [componentEntry]: { importers: [], isEntry: true },
      [mainUtil]: { importers: [mainEntry], isEntry: false },
      [mainEntry]: { importers: [], isEntry: true },
    }
    const meta = {
      getModuleIds: () => Object.keys(modules),
      getModuleInfo: (id: string) => modules[id]
        ? { id, ...modules[id], importedIds: [], dynamicallyImportedIds: [] }
        : null,
    }

    // 模拟 uni-app manualChunks 的关键行为：
    // - .vue? 组件脚本（isVueJs）→ common/vendor；裸 .vue facade 交给 rollup 默认
    // - js/ts：项目内源码按相对路径成 chunk；node_modules 入口可达 → common/vendor
    // - json：EXTNAME_JS_RE 不含 .json（uni-cli-shared），返回 undefined
    const uniLikeManualChunks = (id: string) => {
      if (/\.vue\?/.test(id))
        return 'common/vendor'
      const filename = id.split('?')[0]
      if (!/\.(?:js|ts|mjs)$/.test(filename))
        return undefined
      if (filename.startsWith(inputDir) && !filename.includes('node_modules'))
        return filename.slice(inputDir.length + 1).replace(/\.[^.]+$/, '')
      return 'common/vendor'
    }

    const options = new ParseOptions({
      chunkPriority: 'optimizer',
      features: { packageSplit: true, asyncImport: false, asyncComponent: false },
    }).optimizer
    const plugin = SubPackagesOptimization(true, options, { debug: ['moved', 'common-fallback', 'default'], summary: true })

    const config = {
      build: { rollupOptions: { output: { manualChunks: uniLikeManualChunks } } },
    }
    ;(plugin as unknown as { configResolved: (config: unknown) => void }).configResolved(config)
    const merged = (config.build.rollupOptions.output as { manualChunks: (id: string, meta: unknown) => string | undefined }).manualChunks

    // 修复点 1：分包组件入口不再被判成主包，分包私有模块可判给分包 vendor
    expect(merged(componentScript, meta)).toBe('pages-homepage/common/vendor')
    expect(merged(zhJson, meta)).toBe('pages-homepage/common/vendor')

    // 修复点 2：主包也在引用的分包内模块（含 .json）必须留在主包 common/vendor，
    // 修复前 en.json 被按源码路径落进 pages-homepage/，主包 vendor 同步 require 它导致启动崩溃
    expect(merged(i18nIndex, meta)).toBe('common/vendor')
    expect(merged(enJson, meta)).toBe('common/vendor')

    // 主包自有源码维持 uni 的按源码路径 chunk 行为
    expect(merged(mainUtil, meta)).toBe('utils/track')
  })
})
