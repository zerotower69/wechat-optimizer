import path from 'node:path'
import process from 'node:process'
import { diffStrings } from './utils/diff-strings'

/**
 * `js`|`jsx`|`ts`|`uts`|`tsx`|`mjs`|`json`
 * @description json 文件会被处理成 js 模块
 */
export const EXTNAME_JS_RE = /\.(js|jsx|ts|uts|tsx|mjs|json)$/
export const JS_TYPES_RE = /\.(?:j|t)sx?$|\.mjs$/

export const knownJsSrcRE
  = /\.(?:[jt]sx?|m[jt]s|vue|marko|svelte|astro|imba|mdx)(?:$|\?)/

export const CSS_LANGS_RE
  = /\.(css|less|sass|scss|styl|stylus|pcss|postcss|sss)(?:$|\?)/

/** `assets` 或者 `./assets` 开头的文件夹 */
export const ASSETS_DIR_RE = /^(\.?\/)?assets\//

/** `src` 或者 `./src` 开头的文件夹 */
export const SRC_DIR_RE = /^(\.?\/)?src\//

/** 文件后缀 */
export const EXT_RE = /\.\w+$/

export function isCSSRequest(request: string): boolean {
  return CSS_LANGS_RE.test(request)
}

interface UniEnv {
  rootDir: string
  inputDir: string
  outputDir: string
  srcDiffPath: string
}

let cachedUniEnv: UniEnv | undefined
let cachedEnvSignature: string | undefined

/**
 * 惰性解析 uni 构建环境变量。
 * 只有在构建期真正用到路径时才要求 `VITE_ROOT_DIR` / `UNI_INPUT_DIR` / `UNI_OUTPUT_DIR` 存在，
 * 保证 `import { createStrategy } from '@kaitow/wechat-optimizer'` 这类纯导入场景（Bridge、MCP、配置文件加载）不会在模块作用域抛错。
 */
function resolveUniEnv(): UniEnv {
  // env 变更（切换 UNI_INPUT_DIR 等）必须使缓存失效，否则多构建/测试场景读到旧路径
  const envSignature = `${process.env.VITE_ROOT_DIR}\u0000${process.env.UNI_INPUT_DIR}\u0000${process.env.UNI_OUTPUT_DIR}`
  if (cachedUniEnv && cachedEnvSignature === envSignature)
    return cachedUniEnv

  /**
   * 项目根路径
   *
   * // TODO: 后续自实现项目根路径的查找
   */
  const configuredRootDir = process.env.VITE_ROOT_DIR
  if (!configuredRootDir) {
    throw new Error('`ROOT_DIR` is not defined')
  }
  const rootDir = path.resolve(configuredRootDir)

  /**
   * Uniapp 业务源码入口
   */
  const configuredInputDir = process.env.UNI_INPUT_DIR
  if (!configuredInputDir) {
    throw new Error('`UNI_INPUT_DIR` is not defined')
  }
  const inputDir = path.resolve(configuredInputDir)

  // UNI_INPUT_DIR 必须包含于 ROOT_DIR
  const inputRelativePath = path.relative(rootDir, inputDir)
  if (inputRelativePath === '..' || inputRelativePath.startsWith(`..${path.sep}`) || path.isAbsolute(inputRelativePath)) {
    throw new Error('`UNI_INPUT_DIR` must be inside `VITE_ROOT_DIR`')
  }

  /**
   * Uniapp 输出目录
   */
  const configuredOutputDir = process.env.UNI_OUTPUT_DIR
  if (!configuredOutputDir) {
    throw new Error('`UNI_OUTPUT_DIR` is not defined')
  }
  const outputDir = path.resolve(configuredOutputDir)

  const pathDiff = diffStrings(rootDir, inputDir)
  cachedUniEnv = {
    rootDir,
    inputDir,
    outputDir,
    /**
     * uniapp 业务源码路径与项目根路径的差异
     */
    srcDiffPath: !pathDiff.diffA && !pathDiff.suffix && pathDiff.prefix === rootDir ? pathDiff.diffB : '',
  }
  return cachedUniEnv
}

/** 项目根路径（调用时解析，需要构建环境已设置 `VITE_ROOT_DIR`） */
export function getRootDir(): string {
  return resolveUniEnv().rootDir
}

/** Uniapp 业务源码入口（调用时解析） */
export function getUniInputDir(): string {
  return resolveUniEnv().inputDir
}

/** Uniapp 输出目录（调用时解析） */
export function getUniOutputDir(): string {
  return resolveUniEnv().outputDir
}

/** 业务源码路径与项目根路径的差异（调用时解析） */
export function getUniSrcDiffPath(): string {
  return resolveUniEnv().srcDiffPath
}
