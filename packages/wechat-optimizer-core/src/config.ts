import type { BuildCommand, CustomAdapter } from './adapter'
import type { BuildSettings, McpMutationSettings } from './schema'
import fs from 'node:fs'
import path from 'node:path'
import { createJiti } from 'jiti'

const CONFIG_FILENAMES = [
  'inspector.config.ts',
  'inspector.config.mts',
  'inspector.config.mjs',
  'inspector.config.js',
] as const

const LEGACY_OPTION_KEYS = [
  'features',
  'enable',
  'optimization',
  'mainPackage',
  'dependencies',
  'experimental',
  'chunkPriority',
  'report',
  'logger',
  'logToFile',
] as const

export interface OptimizerConfig {
  features?: Record<string, boolean>
  mainPackage?: { modules?: readonly string[], dependencies?: readonly string[] }
  dependencies?: { strategy?: unknown, exclude?: readonly string[], shared?: readonly string[] }
  experimental?: { copyToSubpackages?: readonly string[] }
  chunkPriority?: 'optimizer' | 'user'
  report?: Record<string, unknown>
  logger?: boolean | Record<string, unknown>
  logToFile?: boolean | string
  [key: string]: unknown
}

export interface InspectorConfig {
  optimizer: OptimizerConfig
  analysis?: AnalysisConfig
  mcp?: Partial<McpMutationSettings>
  source?: Record<string, unknown>
  bridge?: Record<string, unknown>
}

export interface AnalysisConfig {
  adapter?: string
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

export function defineInspectorConfig<T extends InspectorConfig>(config: T): T {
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
    enabled: options.enabled ?? usesLegacyOptions,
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
      source: path.relative(root, configFile).replaceAll(path.sep, '/'),
      diagnostics: [],
    }
  }
  catch (error) {
    return {
      config: { optimizer: {} },
      source: path.relative(root, configFile).replaceAll(path.sep, '/'),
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
  if (config.source && typeof config.source === 'object') {
    normalized.source = config.source as Record<string, unknown>
  }
  if (config.analysis && typeof config.analysis === 'object') {
    normalized.analysis = config.analysis as AnalysisConfig
  }
  if (config.mcp && typeof config.mcp === 'object')
    normalized.mcp = config.mcp as Partial<McpMutationSettings>
  if (config.bridge && typeof config.bridge === 'object') {
    normalized.bridge = config.bridge as Record<string, unknown>
  }
  return normalized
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
