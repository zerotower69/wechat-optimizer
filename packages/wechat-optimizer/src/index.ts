import type { OptimizationControlOptions } from '@zero/wechat-optimizer-core'
import type { IOptions } from './type'
import fs from 'node:fs'
import process from 'node:process'
import { createOptimizationControl, loadInspectorConfig } from '@zero/wechat-optimizer-core'
import { name } from '../package.json'
import { logger } from './common/Logger'
import { ParseOptions } from './common/ParseOptions'
import AsyncComponentProcessor from './plugin/async-component-processor'
import AsyncImportProcessor from './plugin/async-import-processor'
import SubPackagesOptimization from './plugin/subpackages-optimization'
import { ensureDirectoryExists, initializeVitePathResolver } from './utils'
import { configureVueCompiler } from './utils/vue/compiler'

export type * from './type'

export default (options: IOptions = {}): any => {
  const control = createOptimizationControl(options as unknown as OptimizationControlOptions)
  if (!control.enabled)
    return []

  const loaded = loadInspectorConfig({ root: process.cwd(), configFile: control.configFile })
  const resolvedOptions = resolveOptions(options, control.legacyOptions as IOptions, loaded)
  if (!resolvedOptions) {
    logger.warn('[optimization] inspector.config.* was not found; pass existing optimizer options or create a config file.')
    return []
  }
  if (control.usesLegacyOptions && loaded.source) {
    const runtimeOnlyKeys = new Set(['report', 'logger', 'logToFile'])
    const hasBusinessLegacyOptions = Object.keys(control.legacyOptions).some(key => !runtimeOnlyKeys.has(key))
    if (hasBusinessLegacyOptions) {
      logger.warn('[optimization] direct options are a compatibility fallback; migrate them to inspector.config.*.')
    }
  }

  const parse = new ParseOptions(resolvedOptions)

  let logToFile = resolvedOptions.logToFile
  if (logToFile) {
    logToFile = typeof logToFile === 'string' ? logToFile : `node_modules/.cache/${name}/logs.log`
    if (typeof logToFile !== 'string') {
      logger.warn(`logToFile should be a string, using default path: node_modules/.cache/${name}/logs.log`)
      logToFile = `node_modules/.cache/${name}/logs.log`
    }
    ensureDirectoryExists(logToFile)
    // 删除旧的日志文件
    try {
      fs.unlinkSync(logToFile)
    }
    catch (error) {
      logger.error(`Failed to delete old log file: ${error}`)
    }

    logger.onLog = (context, level, message, timestamp) => {
      const line = `${context} ${level} [${timestamp}]: ${message}`
      fs.writeFileSync(logToFile as string, `${line}\n`, { flag: 'a' })
    }
  }

  const platform = process.env.UNI_PLATFORM

  logger.info(`[main] 当前构建平台: ${platform}`, !true)

  return [
    {
      name: 'optimization:initialized',
      config(config: any) {
        initializeVitePathResolver(config)
      },
      configResolved(config: any) {
        configureVueCompiler(config.root)
      },
    },
    // 分包优化
    parse.features.packageSplit && SubPackagesOptimization(parse.logger.packageSplit, parse.optimizer, parse.loggerOptions),
    // js/ts插件的异步调用
    parse.features.asyncImport && AsyncImportProcessor(parse.logger.asyncImport),
    // vue组件的异步调用
    parse.features.asyncComponent && AsyncComponentProcessor(parse.logger.asyncComponent),
  ]
}

function resolveOptions(
  options: IOptions,
  legacyOptions: IOptions,
  loaded: ReturnType<typeof loadInspectorConfig>,
): IOptions | undefined {
  if (!loaded.source)
    return Object.keys(legacyOptions).length ? legacyOptions : undefined

  const configOptions = loaded.config.optimizer as IOptions
  return {
    ...legacyOptions,
    ...configOptions,
    enabled: options.enabled,
    configFile: options.configFile,
    features: { ...legacyOptions.features, ...configOptions.features },
    mainPackage: { ...legacyOptions.mainPackage, ...configOptions.mainPackage },
    dependencies: { ...legacyOptions.dependencies, ...configOptions.dependencies },
    experimental: { ...legacyOptions.experimental, ...configOptions.experimental },
    report: { ...legacyOptions.report, ...configOptions.report },
  }
}

export { createStrategy } from './utils/uniapp/node-modules-package-strategy'
