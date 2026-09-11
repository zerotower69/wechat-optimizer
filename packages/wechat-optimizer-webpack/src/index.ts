import type { OptimizerPluginOptions, ResolvedOptimizerPluginOptions, SourceDependencyGraph, SourceGraphNode, SourceGraphRelation } from '@kaitow/wechat-optimizer-core'
import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import process from 'node:process'
import { optimizerReportCacheDirectory, optimizerReportFilenames, resolveOptimizerPluginOptions } from '@kaitow/wechat-optimizer-core'

export type { OptimizerPluginOptions, ResolvedOptimizerPluginOptions } from '@kaitow/wechat-optimizer-core'

export interface WebpackAssetLike {
  source: () => string | Buffer
  size?: () => number
}

export interface WebpackModuleLike {
  resource?: string
  dependencies?: Iterable<{ module?: WebpackModuleLike }>
  reasons?: Iterable<{ module?: WebpackModuleLike }>
  identifier?: () => string
}

export interface WebpackCompilationLike {
  assets?: Record<string, WebpackAssetLike>
  modules?: Iterable<WebpackModuleLike>
  moduleGraph?: {
    getOutgoingConnections: (module: WebpackModuleLike) => Iterable<{ module?: WebpackModuleLike }>
  }
}

export interface WebpackCompilerLike {
  context?: string
  version?: string
  webpack?: { version?: string }
  options?: {
    module?: {
      rules?: WebpackRuleLike[]
    }
  }
  hooks: {
    emit?: {
      tapAsync: (name: string, handler: (compilation: WebpackCompilationLike, callback: (error?: Error) => void) => void) => void
    }
  }
}

export interface OptimizerAnalysisInput {
  compiler: WebpackCompilerLike
  compilation: WebpackCompilationLike
  context: string
  options: ResolvedOptimizerPluginOptions
  sourceGraph: SourceDependencyGraph
}

export interface WebpackOptimizerPluginOptions extends OptimizerPluginOptions {
  analyze?: (input: OptimizerAnalysisInput) => unknown | Promise<unknown>
  legacyBuildCompatibility?: boolean
}

interface WebpackLoaderLike {
  loader?: string
  options?: Record<string, unknown>
}

interface WebpackRuleLike extends WebpackLoaderLike {
  oneOf?: WebpackRuleLike[]
  rules?: WebpackRuleLike[]
  use?: Array<string | WebpackLoaderLike> | string | WebpackLoaderLike
}

export interface OptimizerAnalysisReport {
  schemaVersion: 2
  mode: ResolvedOptimizerPluginOptions['mode']
  compiler: { name: 'webpack', version?: string }
  sourceGraph: SourceDependencyGraph
  sourceRecommendations: readonly unknown[]
  buildImpact: {
    measurement: 'preview'
    baselineTotalSize: number
    baselineFileCount: number
    packages: readonly unknown[]
    diagnostics: readonly unknown[]
  }
  assets: Array<{ name: string, size: number }>
  generatedAt: string
}

export abstract class BaseOptimizerPlugin {
  readonly options: WebpackOptimizerPluginOptions
  private readonly appliedCompilers = new WeakSet<WebpackCompilerLike>()
  private readonly sourceGraphs = new WeakMap<WebpackCompilationLike, SourceDependencyGraph>()

  protected constructor(
    options: WebpackOptimizerPluginOptions,
    private readonly expectedMajor: 4 | 5,
  ) {
    this.options = { ...options }
  }

  apply(compiler: WebpackCompilerLike): void {
    assertWebpackMajor(compiler, this.expectedMajor)
    if (!compiler.hooks.emit)
      throw new TypeError('OptimizerPlugin requires the webpack compiler emit hook.')
    if (this.appliedCompilers.has(compiler))
      return
    this.appliedCompilers.add(compiler)

    const context = path.resolve(compiler.context ?? process.cwd())
    const resolvedOptions = resolveOptimizerPluginOptions(this.options, process.env, context)
    if (this.expectedMajor === 4 && this.options.legacyBuildCompatibility !== false)
      applyLegacyWebpack4Compatibility(compiler, context)
    compiler.hooks.emit.tapAsync('OptimizerPlugin', (compilation, callback) => {
      Promise.resolve().then(async () => {
        const sourceGraph = this.getSourceGraph(compilation)
        const input: OptimizerAnalysisInput = { compiler, compilation, context, options: resolvedOptions, sourceGraph }
        const report = await this.options.analyze?.(input) ?? createDefaultReport(compiler, compilation, resolvedOptions, sourceGraph)
        ensureOutputIgnored(context, resolvedOptions.outputDir)
        fs.mkdirSync(resolvedOptions.outputDir, { recursive: true })
        fs.writeFileSync(path.join(resolvedOptions.outputDir, 'analysis.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8')
        writeBridgeReport(context, resolvedOptions.mode, sourceGraph, assetsFromCompilation(compilation))
      }).then(() => callback(), error => callback(error instanceof Error ? error : new Error(String(error))))
    })
  }

  private getSourceGraph(compilation: WebpackCompilationLike): SourceDependencyGraph {
    const cached = this.sourceGraphs.get(compilation)
    if (cached)
      return cached
    const sourceGraph = this.collectSourceGraph(compilation)
    this.sourceGraphs.set(compilation, sourceGraph)
    return sourceGraph
  }

  protected abstract collectSourceGraph(compilation: WebpackCompilationLike): SourceDependencyGraph
}

export function applyLegacyWebpack4Compatibility(compiler: WebpackCompilerLike, context = path.resolve(compiler.context ?? process.cwd())): void {
  const moduleOptions = compiler.options?.module
  if (!moduleOptions?.rules)
    return

  moduleOptions.rules = normalizeLegacyRules(moduleOptions.rules, resolveCompatibleSassImplementation(context))
}

function normalizeLegacyRules(rules: WebpackRuleLike[], sassImplementation?: Record<string, unknown>): WebpackRuleLike[] {
  return rules.flatMap((rule) => {
    if (!rule || typeof rule !== 'object')
      return [rule]

    normalizeLegacySassLoader(rule, sassImplementation)
    if (rule.oneOf)
      rule.oneOf = normalizeLegacyRules(rule.oneOf, sassImplementation)
    if (rule.rules)
      rule.rules = normalizeLegacyRules(rule.rules, sassImplementation)

    if (Array.isArray(rule.use)) {
      rule.use.forEach((loader) => {
        if (loader && typeof loader === 'object')
          normalizeLegacySassLoader(loader, sassImplementation)
      })
      const normalizedUse = rule.use.filter(loader => !isLegacyEslintLoader(loader))
      if (normalizedUse.length === 0 && rule.use.length > 0)
        return []
      rule.use = normalizedUse
    }
    else if (isLegacyEslintLoader(rule.use) || isLegacyEslintLoader(rule)) {
      return []
    }

    return [rule]
  })
}

function normalizeLegacySassLoader(loader: WebpackLoaderLike, sassImplementation?: Record<string, unknown>): void {
  if (!isDcloudSassLoader(loader) || !loader.options || loader.options.additionalData === undefined)
    return

  if (loader.options.prependData === undefined)
    loader.options.prependData = loader.options.additionalData
  delete loader.options.additionalData
  if (sassImplementation)
    loader.options.implementation = sassImplementation
}

function resolveCompatibleSassImplementation(context: string): Record<string, unknown> | undefined {
  const projectRequire = createRequire(path.join(context, 'package.json'))
  try {
    return projectRequire('sass') as Record<string, unknown>
  }
  catch {}

  try {
    const nodeSass = projectRequire('node-sass') as Record<string, unknown>
    if (typeof nodeSass.info !== 'string' || nodeSass.info.startsWith('node-sass\t4.'))
      return nodeSass
    return { ...nodeSass, info: nodeSass.info.replace(/^node-sass\t[^\t\n]+/, 'node-sass\t4.14.1') }
  }
  catch {
    return undefined
  }
}

function isDcloudSassLoader(loader: unknown): loader is WebpackLoaderLike {
  return isLoader(loader, 'sass-loader')
    && typeof loader.loader === 'string'
    && loader.loader.replace(/\\/g, '/').includes('@dcloudio/vue-cli-plugin-uni/packages/sass-loader/')
}

function isLegacyEslintLoader(loader: unknown): loader is WebpackLoaderLike {
  return isLoader(loader, 'eslint-loader')
}

function isLoader(loader: unknown, packageName: string): loader is WebpackLoaderLike {
  if (typeof loader === 'string')
    return loader.replace(/\\/g, '/').includes(`/${packageName}/`)
  return Boolean(loader && typeof loader === 'object' && typeof (loader as WebpackLoaderLike).loader === 'string'
    && (loader as WebpackLoaderLike).loader!.replace(/\\/g, '/').includes(`/${packageName}/`))
}

export function collectWebpack4SourceGraph(compilation: WebpackCompilationLike): SourceDependencyGraph {
  return createSourceGraph(compilation.modules ?? [], module => [...(module.dependencies ?? [])].map(dependency => dependency.module).filter(isModule))
}

export function collectWebpack5SourceGraph(compilation: WebpackCompilationLike): SourceDependencyGraph {
  const moduleGraph = compilation.moduleGraph
  return createSourceGraph(compilation.modules ?? [], module => moduleGraph
    ? [...moduleGraph.getOutgoingConnections(module)].map(connection => connection.module).filter(isModule)
    : [])
}

export function resolveOptimizerOutputDirectory(context: string, outputDir: string): string {
  return path.resolve(context, outputDir)
}

function createSourceGraph(
  modules: Iterable<WebpackModuleLike>,
  dependencies: (module: WebpackModuleLike) => WebpackModuleLike[],
): SourceDependencyGraph {
  const seenModules = new WeakSet<WebpackModuleLike>()
  const moduleIds = new WeakMap<WebpackModuleLike, string>()
  const moduleList: WebpackModuleLike[] = []
  for (const module of modules) {
    if (seenModules.has(module))
      continue
    seenModules.add(module)
    moduleList.push(module)
  }

  const getModuleId = (module: WebpackModuleLike): string => {
    const cached = moduleIds.get(module)
    if (cached)
      return cached
    const id = moduleIdentifier(module)
    moduleIds.set(module, id)
    return id
  }

  const nodes: SourceGraphNode[] = moduleList.map(module => toNode(module, getModuleId(module)))
  const relations: SourceGraphRelation[] = []
  const relationKeys = new Set<string>()
  for (const module of moduleList) {
    const sourceId = getModuleId(module)
    const seenDependencies = new WeakSet<WebpackModuleLike>()
    for (const dependency of dependencies(module)) {
      if (seenDependencies.has(dependency))
        continue
      seenDependencies.add(dependency)
      const targetId = getModuleId(dependency)
      const id = `static-import:${sourceId}->${targetId}`
      if (relationKeys.has(id))
        continue
      relationKeys.add(id)
      relations.push({ id, kind: 'static-import', sourceId, targetId })
    }
  }
  return {
    schemaVersion: 1,
    stage: 'before',
    nodes,
    relations,
    fingerprint: createHash('sha256').update(JSON.stringify({ nodes, relations })).digest('hex'),
    diagnostics: [],
  }
}

function toNode(module: WebpackModuleLike, id: string): SourceGraphNode {
  const normalized = id.replace(/\\/g, '/')
  const marker = '/node_modules/'
  const packageName = normalized.includes(marker) ? readPackageName(normalized.slice(normalized.lastIndexOf(marker) + marker.length)) : undefined
  return {
    id,
    kind: packageName ? 'npm-package-module' : 'source-file',
    name: normalized,
    scope: packageName ? 'node-modules' : 'unknown',
    source: module.resource,
    packageName,
  }
}

function moduleIdentifier(module: WebpackModuleLike): string {
  return module.resource ?? module.identifier?.() ?? 'unknown-module'
}

function readPackageName(relativePath: string): string | undefined {
  const segments = relativePath.split('/').filter(Boolean)
  return segments[0]?.startsWith('@') ? segments.slice(0, 2).join('/') : segments[0]
}

function isModule(module: WebpackModuleLike | undefined): module is WebpackModuleLike {
  return !!module
}

function createDefaultReport(
  compiler: WebpackCompilerLike,
  compilation: WebpackCompilationLike,
  options: ResolvedOptimizerPluginOptions,
  sourceGraph: SourceDependencyGraph,
): OptimizerAnalysisReport {
  const assets = assetsFromCompilation(compilation).sort((left, right) => left.name.localeCompare(right.name))
  return {
    schemaVersion: 2,
    mode: options.mode,
    compiler: { name: 'webpack', version: compiler.webpack?.version ?? compiler.version },
    sourceGraph,
    sourceRecommendations: [],
    buildImpact: {
      measurement: 'preview',
      baselineTotalSize: assets.reduce((total, asset) => total + asset.size, 0),
      baselineFileCount: assets.length,
      packages: [],
      diagnostics: [],
    },
    assets,
    generatedAt: new Date().toISOString(),
  }
}

function assertWebpackMajor(compiler: WebpackCompilerLike, expectedMajor: 4 | 5): void {
  const reportedVersion = compiler.webpack?.version ?? compiler.version
  const detectedMajor = reportedVersion ? Number.parseInt(reportedVersion.split('.')[0], 10) : compiler.webpack ? 5 : 4
  if (detectedMajor !== expectedMajor)
    throw new TypeError(`OptimizerPlugin webpack${expectedMajor} entry cannot run with webpack ${reportedVersion ?? detectedMajor}. Use @kaitow/wechat-optimizer-webpack/webpack${detectedMajor}.`)
}

function ensureOutputIgnored(context: string, outputDir: string): void {
  const relative = path.relative(context, outputDir).replace(/\\/g, '/')
  if (!relative || relative.startsWith('../') || path.isAbsolute(relative))
    return
  const ignorePath = path.join(context, '.gitignore')
  const rule = `/${relative.replace(/^\.\//, '').replace(/\/$/, '')}/`
  const existing = fs.existsSync(ignorePath) ? fs.readFileSync(ignorePath, 'utf8') : ''
  if (existing.split(/\r?\n/).includes(rule))
    return
  const prefix = existing && !existing.endsWith('\n') ? '\n' : ''
  fs.writeFileSync(ignorePath, `${existing}${prefix}${rule}\n`, 'utf8')
}

function assetsFromCompilation(compilation: WebpackCompilationLike): Array<{ name: string, size: number }> {
  return Object.entries(compilation.assets ?? {}).map(([name, asset]) => ({
    name,
    size: asset.size ? asset.size() : Buffer.byteLength(asset.source()),
  }))
}

function writeBridgeReport(
  context: string,
  mode: ResolvedOptimizerPluginOptions['mode'],
  sourceGraph: SourceDependencyGraph,
  assets: Array<{ name: string, size: number }>,
): void {
  const reportDirectory = path.join(context, optimizerReportCacheDirectory)
  fs.mkdirSync(reportDirectory, { recursive: true })
  const graph = {
    schemaVersion: sourceGraph.schemaVersion,
    stage: mode === 'optimize' ? 'after' : 'before',
    nodes: sourceGraph.nodes,
    links: sourceGraph.relations.map(relation => ({
      id: relation.id,
      kind: relation.kind,
      source: relation.sourceId,
      target: relation.targetId,
      crossesPackageBoundary: relation.crossesPackageBoundary,
      metadata: relation.metadata,
    })),
    diagnostics: sourceGraph.diagnostics,
    placements: sourceGraph.placements ?? {},
  }
  const graphFile = mode === 'optimize' ? optimizerReportFilenames.after : optimizerReportFilenames.before
  fs.writeFileSync(path.join(reportDirectory, graphFile), `${JSON.stringify(graph, null, 2)}\n`, 'utf8')
  fs.writeFileSync(path.join(reportDirectory, mode === 'optimize' ? optimizerReportFilenames.wechatAfter : optimizerReportFilenames.wechatBefore), `${JSON.stringify({
    measurement: 'estimated',
    stage: mode === 'optimize' ? 'after' : 'before',
    projectDir: context,
    artifactDir: path.join(context, 'dist/build/mp-weixin'),
    totals: { size: assets.reduce((total, asset) => total + asset.size, 0), fileCount: assets.length },
    diagnostics: [{ code: 'WEBPACK_PLUGIN_PREVIEW', message: 'Webpack plugin asset snapshot; official package size measurement is performed by the Bridge.' }],
  }, null, 2)}\n`, 'utf8')
}
