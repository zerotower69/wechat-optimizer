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
  mainPackage?: { modules?: readonly string[]; dependencies?: readonly string[] }
  dependencies?: { strategy?: unknown; exclude?: readonly string[]; shared?: readonly string[] }
  experimental?: { copyToSubpackages?: readonly string[] }
  chunkPriority?: 'optimizer' | 'user'
  report?: Record<string, unknown>
  logger?: boolean | Record<string, unknown>
  logToFile?: boolean | string
  [key: string]: unknown
}

export interface InspectorConfig {
  optimizer: OptimizerConfig
  source?: Record<string, unknown>
  bridge?: Record<string, unknown>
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
    if (!fs.existsSync(candidate)) return undefined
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
  const config = (value && typeof value === 'object' ? value : {}) as Partial<InspectorConfig>
  return {
    ...config,
    optimizer: (config.optimizer && typeof config.optimizer === 'object' ? config.optimizer : {}) as OptimizerConfig,
  }
}
