import type { BuildCommand, CustomAdapter, ProjectAdapter } from './adapter'
import type { AdapterId, AdapterReference } from './adapter-registry'
import type { BuildSettings, McpMutationSettings } from './schema'
import fs from 'node:fs'
import path from 'node:path'
import { createJiti } from 'jiti'
import { resolveBuiltInAdapter } from './adapter-registry'

const CONFIG_FILENAMES = [
  'inspector.config.ts',
  'inspector.config.js',
  'inspector.config.mjs',
  'inspector.config.cjs',
  'inspector.config.mts',
  'inspector.config.cts',
] as const

const LEGACY_OPTION_KEYS = [
  'features',
  'enable',
  'optimization',
  'mainPackage',
  'dependencies',
  'experimental',
  'artifacts',
  'chunkPriority',
  'report',
  'logger',
  'logToFile',
] as const

export interface OptimizerConfig {
  features?: Record<string, boolean>
  /** 产物评分策略；各项权重会在评分前归一化为百分比。 */
  scoring?: { weights?: ScoreWeights }
  mainPackage?: { modules?: readonly string[], dependencies?: readonly string[] }
  dependencies?: { strategy?: unknown, exclude?: readonly string[], shared?: readonly string[] }
  experimental?: { copyToSubpackages?: readonly string[] }
  artifacts?: { groups?: readonly { id: string, paths: readonly string[], subpackage?: string }[] }
  chunkPriority?: 'optimizer' | 'user'
  report?: Record<string, unknown>
  logger?: boolean | Record<string, unknown>
  logToFile?: boolean | string
  [key: string]: unknown
}

export interface ScoreWeights {
  main?: number
  largest?: number
  total?: number
  risk?: number
}

export interface ResolvedScoreWeights {
  main: number
  largest: number
  total: number
  risk: number
}

export const DEFAULT_SCORE_WEIGHTS: ResolvedScoreWeights = {
  main: 45,
  largest: 20,
  total: 20,
  risk: 15,
}

/** 合并用户策略并归一化，避免任意权重总和导致评分超过 100。 */
export function resolveScoreWeights(weights?: ScoreWeights): ResolvedScoreWeights {
  const merged = {
    main: weights?.main ?? DEFAULT_SCORE_WEIGHTS.main,
    largest: weights?.largest ?? DEFAULT_SCORE_WEIGHTS.largest,
    total: weights?.total ?? DEFAULT_SCORE_WEIGHTS.total,
    risk: weights?.risk ?? DEFAULT_SCORE_WEIGHTS.risk,
  }
  const safe = Object.fromEntries(Object.entries(merged).map(([key, value]) => [key, typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0])) as unknown as ResolvedScoreWeights
  const sum = safe.main + safe.largest + safe.total + safe.risk
  if (sum <= 0)
    return DEFAULT_SCORE_WEIGHTS
  return {
    main: safe.main / sum * 100,
    largest: safe.largest / sum * 100,
    total: safe.total / sum * 100,
    risk: safe.risk / sum * 100,
  }
}

export interface InspectorConfig {
  optimizer: OptimizerConfig
  /** 当前工程的构建平台；现阶段仅支持微信小程序。 */
  platform?: 'mp-weixin'
  /** 构建目标适配器 ID；Core 会自动加载对应的内置适配器。 */
  adapter?: AdapterReference
  analysis?: AnalysisConfig
  mcp?: Partial<McpMutationSettings>
  source?: Record<string, unknown>
  bridge?: Record<string, unknown>
}

/** 配置作者使用的输入类型；适配器只能填写内置 ID，不能手动传入实现对象。 */
export type InspectorConfigInput = Omit<InspectorConfig, 'adapter' | 'analysis'> & {
  adapter?: AdapterId
  analysis?: Omit<AnalysisConfig, 'adapter'> & { adapter?: AdapterId }
}

export interface AnalysisConfig {
  /** 兼容旧配置的分析适配器入口；推荐使用顶层 adapter ID。 */
  adapter?: AdapterReference
  customAdapter?: CustomAdapter
  build?: BuildSettings
  options?: Record<string, unknown>
}

export type ConfigValueSource = 'default' | 'detected' | 'config' | 'override'

export interface ConfigValueOrigin {
  source: ConfigValueSource
  path?: string
}

export interface ResolvedAnalysisConfig {
  settings: BuildSettings
  sources: Readonly<Record<string, ConfigValueOrigin>>
}

export interface ConfigDiagnostic {
  code: 'config-missing' | 'config-invalid'
  message: string
}

export interface LoadedInspectorConfig {
  config: InspectorConfig
  source?: string
  diagnostics: readonly ConfigDiagnostic[]
}

export interface LoadInspectorConfigOptions {
  root: string
  configFile?: string
}

export interface OptimizationControlOptions {
  enabled?: boolean
  configFile?: string
  [key: string]: unknown
}

export interface OptimizationControl {
  enabled: boolean
  configFile?: string
  usesLegacyOptions: boolean
  legacyOptions: OptimizerConfig
}

export function defineInspectorConfig<T extends InspectorConfigInput>(config: T): T {
  return config
}

export function resolveAnalysisConfig(options: {
  config?: InspectorConfig
  configSource?: string
  defaults: BuildSettings
  overrides?: { build?: Partial<BuildSettings>, mcp?: Partial<McpMutationSettings> }
}): ResolvedAnalysisConfig {
  const configBuild = options.config?.analysis?.build
  const overrideBuild = options.overrides?.build
  const settings = {
    baseline: mergeBuildCommand(options.defaults.baseline, configBuild?.baseline, overrideBuild?.baseline),
    optimized: mergeBuildCommand(options.defaults.optimized, configBuild?.optimized, overrideBuild?.optimized),
    budgets: { ...(options.defaults.budgets ?? {}), ...(configBuild?.budgets ?? {}), ...(overrideBuild?.budgets ?? {}) },
    mcp: { allowMutations: false, allowGitMutations: false, ...(options.config?.mcp ?? {}), ...(options.overrides?.mcp ?? {}) },
  } as BuildSettings
  const sources: Record<string, ConfigValueOrigin> = {}
  for (const stage of ['baseline', 'optimized'] as const) {
    for (const field of ['executable', 'args', 'shell', 'outputDirectory', 'cwd', 'environment'] as const) {
      const source = overrideBuild?.[stage] && field in overrideBuild[stage]
        ? 'override'
        : configBuild?.[stage] && field in configBuild[stage]
          ? 'config'
          : 'default'
      sources[`${stage}.${field}`] = { source, ...(source === 'config' && options.configSource ? { path: `${options.configSource}:analysis.build.${stage}.${field}` } : {}) }
    }
  }
  sources['mcp.allowMutations'] = { source: options.overrides?.mcp && 'allowMutations' in options.overrides.mcp ? 'override' : options.config?.mcp && 'allowMutations' in options.config.mcp ? 'config' : 'default' }
  sources['mcp.allowGitMutations'] = { source: options.overrides?.mcp && 'allowGitMutations' in options.overrides.mcp ? 'override' : options.config?.mcp && 'allowGitMutations' in options.config.mcp ? 'config' : 'default' }
  return { settings, sources }
}

function mergeBuildCommand(defaults: BuildCommand, config?: Partial<BuildCommand>, override?: Partial<BuildCommand>): BuildCommand {
  return { ...defaults, ...config, ...override, args: override?.args ?? config?.args ?? defaults.args }
}

export function createOptimizationControl(options: OptimizationControlOptions = {}): OptimizationControl {
  const optionRecord = options as Record<string, unknown>
  const legacyOptions = Object.fromEntries(
    LEGACY_OPTION_KEYS
      .filter(key => key in options)
      .map(key => [key, optionRecord[key]]),
  ) as OptimizerConfig
  const usesLegacyOptions = Object.keys(legacyOptions).length > 0

  return {
    enabled: options.enabled ?? true,
    configFile: options.configFile,
    usesLegacyOptions,
    legacyOptions,
  }
}

export function loadInspectorConfig(options: LoadInspectorConfigOptions): LoadedInspectorConfig {
  const root = path.resolve(options.root)
  const configFile = resolveConfigFile(root, options.configFile)
  if (!configFile) {
    return {
      config: { optimizer: {} },
      diagnostics: [{ code: 'config-missing', message: 'No inspector.config.* file was found.' }],
    }
  }

  try {
    const jiti = createJiti(import.meta.url, { interopDefault: true })
    const loaded = jiti(configFile) as unknown
    const config = normalizeConfig(loaded)
    return {
      config,
      source: path.relative(root, configFile).split(path.sep).join('/'),
      diagnostics: [],
    }
  }
  catch (error) {
    return {
      config: { optimizer: {} },
      source: path.relative(root, configFile).split(path.sep).join('/'),
      diagnostics: [{ code: 'config-invalid', message: error instanceof Error ? error.message : String(error) }],
    }
  }
}

function resolveConfigFile(root: string, configFile?: string): string | undefined {
  if (configFile) {
    const candidate = path.resolve(root, configFile)
    if (!fs.existsSync(candidate))
      return undefined
    return candidate
  }

  const candidates = CONFIG_FILENAMES
    .map(filename => path.join(root, filename))
    .filter(filename => fs.existsSync(filename))
  if (candidates.length > 1) {
    throw new Error(`Multiple inspector config files found: ${candidates.map(filename => path.basename(filename)).join(', ')}`)
  }
  return candidates[0]
}

function normalizeConfig(value: unknown): InspectorConfig {
  const record = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  // jiti 加载 `export default` 的配置文件时，结果可能带有 `default` 包装层；
  // 只保留 InspectorConfig 已知的键，避免模块命名空间属性泄漏到配置快照。
  const config = (record.default && typeof record.default === 'object'
    ? record.default
    : record) as Partial<InspectorConfig>
  const normalized: InspectorConfig = {
    optimizer: (config.optimizer && typeof config.optimizer === 'object' ? config.optimizer : {}) as OptimizerConfig,
  }
  if (config.platform !== undefined) {
    if (config.platform !== 'mp-weixin')
      throw new Error(`Unsupported platform: ${String(config.platform)}. Current support is mp-weixin.`)
    normalized.platform = config.platform
  }
  if (config.adapter !== undefined)
    normalized.adapter = resolveConfigAdapter(config.adapter, 'adapter')
  if (config.source && typeof config.source === 'object') {
    normalized.source = config.source as Record<string, unknown>
  }
  if (config.analysis && typeof config.analysis === 'object') {
    const analysis = config.analysis as AnalysisConfig
    normalized.analysis = {
      ...analysis,
      ...(analysis.adapter !== undefined ? { adapter: resolveConfigAdapter(analysis.adapter, 'analysis.adapter') } : {}),
    }
  }
  if (config.mcp && typeof config.mcp === 'object')
    normalized.mcp = config.mcp as Partial<McpMutationSettings>
  if (config.bridge && typeof config.bridge === 'object') {
    normalized.bridge = config.bridge as Record<string, unknown>
  }
  return normalized
}

function resolveConfigAdapter(value: unknown, field: string): ProjectAdapter {
  if (typeof value === 'string') {
    const adapter = resolveBuiltInAdapter(value)
    if (!adapter)
      throw new Error(`Unknown ${field} ID "${value}". Available IDs: uniapp-vite, uniapp-webpack, taro1-webpack, taro2-webpack, taro3-webpack, wechat-native.`)
    return adapter
  }
  throw new Error(`${field} must be a built-in adapter ID.`)
}

export function sanitizeConfigValue(value: unknown): unknown {
  if (Array.isArray(value))
    return value.map(sanitizeConfigValue)
  if (!value || typeof value !== 'object')
    return value
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, item]) => [
      /token|password|secret|private|env/i.test(key) ? '[REDACTED]' : key,
      sanitizeConfigValue(item),
    ]),
  )
}
