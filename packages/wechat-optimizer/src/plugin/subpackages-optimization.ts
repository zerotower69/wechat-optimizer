/* eslint-disable unused-imports/no-unused-vars */
/* eslint-disable node/prefer-global/process */
import type { Plugin } from 'vite'
import type { ISubPkgsInfo, LogCategory, LoggerOptions, ManualChunkMeta, ManualChunksOption, ModuleInfo, OptimizationGraphStages, OptimizerOptions, StrategyDecision } from '../type'
import type { StaticDependencyGraph, StaticDependencyGraphSnapshot, StaticDependencyPlacement } from '../utils/uniapp'
import fs from 'node:fs'
import path from 'node:path'
import { logger } from '../common/Logger'
import { EXTNAME_JS_RE, getRootDir, getUniInputDir, getUniOutputDir } from '../constants'
import { moduleIdProcessor as _moduleIdProcessor, normalizePath } from '../utils'
import { analyzeNodeModulesStrategyImporters, applySubpackageOverlay, buildArtifactDependencyGraphSnapshot, buildDependencyProvenanceReport, checkSubpackageSourceConvention, createExperimentalReplicationPolicy, createMainSharedMatcher, createNodeModulesRelocationPlan, createNodeModulesStrategyContext, createStaticDependencyGraph, createSubpackageRegistry, detectPackageManager, emitOptimizationReports, getNodeModulePackage, isSubpackageVendorChunk, normalizeArtifactGroups, normalizeNodeModulesStrategies, parseManifestJsonOnce, parseMiniProgramPagesJson, parseVirtualModule, relocateArtifactGroups, relocateNodeModulesPackages, resolveNodeModulesStrategy, toSourceDependencyGraph } from '../utils/uniapp'

/**
 * ### uniapp 分包优化插件
 */
export function SubPackagesOptimization(
  enableLogger: boolean,
  options: Required<OptimizerOptions>,
  loggerOptions: Required<LoggerOptions>,
): Plugin {
  const platform = process.env.UNI_PLATFORM
  const inputDir = getUniInputDir()
  const packageManager = detectPackageManager(getRootDir())
  const {
    experimental,
    mainPackage,
    chunkPriority,
    dependencies,
    artifacts,
    report,
  } = options

  if (!platform || !inputDir) {
    throw new Error('`UNI_INPUT_DIR` or `UNI_PLATFORM` is not defined')
  }

  // #region 分包优化参数获取
  const manifestJson = parseManifestJsonOnce(inputDir)
  const platformOptions = manifestJson[platform] || {}
  const platformOptimization = platformOptions.optimization || {}
  process.env.UNI_OPT_TRACE = `${!!platformOptimization.subPackages}`

  const pagesJsonPath = path.resolve(inputDir, 'pages.json')
  const jsonStr = fs.readFileSync(pagesJsonPath, 'utf8')
  const { appJson } = parseMiniProgramPagesJson(jsonStr, platform, { subpackages: true })

  process.UNI_SUBPACKAGES = appJson.subPackages || {}
  // #endregion

  // #region subpackage
  const UNI_SUBPACKAGES = process.UNI_SUBPACKAGES || {}
  const subPkgsInfo: ISubPkgsInfo[] = Object.values(UNI_SUBPACKAGES)
  const normalFilter = ({ independent }: ISubPkgsInfo) => !independent
  const independentFilter = ({ independent }: ISubPkgsInfo) => independent
  /** 先去除尾部的`/`，再添加`/`，兼容pages.json中以`/`结尾的路径 */
  const map2Root = ({ root }: ISubPkgsInfo) => `${root.replace(/\/$/, '')}/`
  const normalSubPackageRoots = new Set(subPkgsInfo.filter(normalFilter).map(map2Root))
  const independentSubpackageRoots = subPkgsInfo.filter(independentFilter).map(map2Root)
  const subpackageRegistry = createSubpackageRegistry([...normalSubPackageRoots])
  const knownSubpackageRoots = new Set([...subpackageRegistry.knownRoots])
  const nodeModulesStrategies = normalizeNodeModulesStrategies(dependencies.strategy)
  const mainSharedMatcher = createMainSharedMatcher(mainPackage)
  const experimentalReplication = createExperimentalReplicationPolicy(experimental)

  const resolveSubpackageGroup = (groupId: string, explicitRoot?: string) => {
    const root = subpackageRegistry.resolveGroup(groupId, explicitRoot)
    normalSubPackageRoots.add(`${root}/`)
    knownSubpackageRoots.add(root)
    return root
  }

  const logCounts: Record<LogCategory, number> = {
    'moved': 0,
    'common-fallback': 0,
    'default': 0,
    'uni-skipped': 0,
  }

  const verboseCategories = new Set(loggerOptions.debug)
  const logOptimization = (category: LogCategory, message: string) => {
    logCounts[category]++
    if (!verboseCategories.has(category)) {
      return
    }
    logger.debug(`[optimization][${category}] ${message}`, !enableLogger)
  }

  const logOptimizationCounts = () => {
    if (!loggerOptions.summary) {
      return
    }
    logger.info(
      `[optimization][count] [moved]=${logCounts.moved} [common-fallback]=${logCounts['common-fallback']} [default]=${logCounts.default} [uni-skipped]=${logCounts['uni-skipped']}`,
      !enableLogger,
    )
  }

  /**
   * # id处理器
   * @description 将 moduleId 转换为相对于 inputDir 的路径并去除查询参数后缀
   */
  function moduleIdProcessor(id: string, removeQuery = true) {
    return _moduleIdProcessor(id, getUniInputDir(), removeQuery)
  }
  // 相对项目根的路径前缀（通常为 'src/'），用于还原「相对 inputDir」的模块路径
  const inputDirSegment = `${path.basename(inputDir)}/`
  const classifyModule = (id: string, normalizedId: string) => {
    const virtual = parseVirtualModule(id).descriptor
    if (virtual) {
      const virtualRoot = virtual.independentRoot ? `${virtual.independentRoot.replace(/\/$/, '')}/` : undefined
      if (virtualRoot) {
        return {
          scope: 'subpackage' as const,
          subpackageRoot: virtualRoot,
          isVirtual: true as const,
          virtualType: virtual.type,
        }
      }
      // 非 independent 的虚拟页面/组件：按 payload 里的源文件路径归属分包。
      // 修复前一律判给 main，导致所有模块的 importer 闭包都含「主包入口」，
      // packageSplit 的 defaultChunk 永远不触发（moved=0，特性形同虚设）。
      const payloadPath = normalizePath(virtual.filepath)
      const payloadRelative = path.isAbsolute(payloadPath)
        ? normalizePath(path.relative(getUniInputDir(), payloadPath))
        : payloadPath
      const payloadRoot = [...normalSubPackageRoots].find(
        root => payloadRelative === root.replace(/\/$/, '') || payloadRelative.startsWith(root),
      )
      if (payloadRoot) {
        return {
          scope: 'subpackage' as const,
          subpackageRoot: payloadRoot,
          isVirtual: true as const,
          virtualType: virtual.type,
        }
      }
      return {
        scope: 'main' as const,
        isVirtual: true as const,
        virtualType: virtual.type,
      }
    }
    // 修复：归一化到「相对 inputDir」再比对。normalizedId 由 moduleIdProcessor 产生，
    // 只剥掉了 rootDir（项目根），因此形如 src/pages-homepage/...，而分包 root 是
    // pages-homepage，indexOf(...)===0 永不成立 —— 结果所有非虚拟模块都判成 main，
    // 兜底分支再把分包源码按 src/... 塞进主包，造成主包 require 分包（启动崩溃）。
    const inputRelative = normalizedId.startsWith(inputDirSegment) ? normalizedId.slice(inputDirSegment.length) : normalizedId
    const subpackageRoot = [...normalSubPackageRoots].find(root => inputRelative.indexOf(root) === 0)
    if (subpackageRoot) {
      // 分包 workspace 自装的 npm 副本：scope 归分包，同时带出包名供声明式策略匹配
      const isNodeModulesCopy = inputRelative.includes('/node_modules/') || inputRelative.startsWith('node_modules/')
      return {
        scope: 'subpackage' as const,
        subpackageRoot,
        nodeModulePackage: isNodeModulesCopy ? getNodeModulePackage(inputRelative) : undefined,
        isVirtual: false as const,
      }
    }

    const isNodeModules = normalizedId.startsWith('node_modules/') || normalizedId.includes('/node_modules/')
    if (isNodeModules) {
      return {
        scope: 'node-modules' as const,
        nodeModulePackage: getNodeModulePackage(normalizedId),
        isVirtual: false as const,
      }
    }

    return { scope: 'main' as const, isVirtual: false as const }
  }

  let staticDependencyGraph: StaticDependencyGraph | undefined
  let beforeDependencyGraphSnapshot: StaticDependencyGraphSnapshot | undefined
  let planDependencyGraphSnapshot: StaticDependencyGraphSnapshot | undefined
  let mainSharedSourceClosure: ReadonlySet<string> | undefined
  const modulePlacements = new Map<string, StaticDependencyPlacement>()
  const getStaticDependencyGraph = (meta: ManualChunkMeta) => {
    if (!staticDependencyGraph) {
      staticDependencyGraph = createStaticDependencyGraph(meta, {
        normalizeId: moduleIdProcessor,
        classify: classifyModule,
        packageManager,
      })
      beforeDependencyGraphSnapshot = staticDependencyGraph.toSnapshot('before')
    }
    return staticDependencyGraph
  }

  const recordModulePlacement = (id: string, placement: StaticDependencyPlacement) => {
    const previous = modulePlacements.get(id)
    modulePlacements.set(id, {
      ...previous,
      ...placement,
    })
  }

  const getCoreDependencyGraphSnapshot = () => {
    if (!staticDependencyGraph) {
      return undefined
    }
    planDependencyGraphSnapshot = staticDependencyGraph.toSnapshot(
      'plan',
      Object.fromEntries(modulePlacements.entries()),
    )
    return planDependencyGraphSnapshot
  }

  const getMainSharedSourceClosure = (graph: StaticDependencyGraph) => {
    if (mainSharedSourceClosure) {
      return mainSharedSourceClosure
    }

    const closure = new Set<string>()
    const roots = graph.getNodes().filter(node => (
      node.scope === 'main'
      && !node.isVirtual
      && mainSharedMatcher.matchesModule(node.normalizedId)
    ))
    for (const root of roots) {
      for (const id of graph.getStaticDependencyClosure(root.id)) {
        const dependency = graph.getNode(id)
        if (dependency.scope === 'main' && !dependency.isVirtual) {
          closure.add(id)
        }
      }
    }
    mainSharedSourceClosure = closure
    return mainSharedSourceClosure
  }

  const nodeModulesStrategyAnalysisCache = new Map<readonly string[], ReturnType<typeof analyzeNodeModulesStrategyImporters>>()
  const strategyDecisions: StrategyDecision[] = []
  const conventionWarnings = new Set<string>()
  const experimentalReplicationWarnings = new Set<string>()
  const experimentalReplicationTargets = new Map<string, Set<string>>()
  const nodeModulesRelocationTargets = new Map<string, {
    subpackages: Set<string>
    dependencies: 'direct' | 'static'
    mainCopy: 'keep' | 'removeIfUnused'
  }>()

  const getNodeModulesStrategyAnalysis = (importers: readonly string[], graph: StaticDependencyGraph) => {
    const cached = nodeModulesStrategyAnalysisCache.get(importers)
    if (cached) {
      return cached
    }
    const analysis = analyzeNodeModulesStrategyImporters(importers, graph)
    nodeModulesStrategyAnalysisCache.set(importers, analysis)
    return analysis
  }

  const addNodeModulesRelocationPlan = (plan: NonNullable<ReturnType<typeof createNodeModulesRelocationPlan>>) => {
    for (const packageName of plan.packageNames) {
      const replicate = experimentalReplication.isEnabledForPackage(packageName)
      const mainCopy = experimentalReplication.resolveMainCopy(packageName, plan.mainCopy)
      const current = nodeModulesRelocationTargets.get(packageName) ?? {
        subpackages: new Set<string>(),
        dependencies: 'direct' as const,
        mainCopy: 'removeIfUnused' as const,
      }
      plan.subpackages.forEach(subpackage => current.subpackages.add(subpackage))
      if (plan.dependencies === 'static') {
        current.dependencies = 'static'
      }
      if (!replicate && current.mainCopy !== 'removeIfUnused' && mainCopy !== 'removeIfUnused' && current.mainCopy !== mainCopy) {
        throw new Error(`[optimization] conflicting mainCopy policies for ${packageName}`)
      }
      if (mainCopy !== 'removeIfUnused') {
        current.mainCopy = mainCopy
      }
      if (replicate) {
        const subpackages = experimentalReplicationTargets.get(packageName) ?? new Set<string>()
        plan.subpackages.forEach(subpackage => subpackages.add(subpackage))
        experimentalReplicationTargets.set(packageName, subpackages)
        if (!experimentalReplicationWarnings.has(packageName)) {
          experimentalReplicationWarnings.add(packageName)
          logger.warn(
            `[optimization][experimental][replicate] ${packageName} will keep its main-package copy and be copied to matching subpackages`,
            !enableLogger,
          )
        }
      }
      nodeModulesRelocationTargets.set(packageName, current)
    }
  }
  /** 判断该模块引用的模块是否有跨包引用的组件 */
  const hasMainPackageComponent = function (moduleInfo: Partial<ModuleInfo>, subPackageRoot?: string) {
    if (moduleInfo.id && moduleInfo.importedIdResolutions) {
      for (let index = 0; index < moduleInfo.importedIdResolutions.length; index++) {
        const m = moduleInfo.importedIdResolutions[index]

        if (m && m.id) {
          const name = moduleIdProcessor(m.id)
          // 判断是否为组件
          if (name.includes('.vue') || name.includes('.nvue')) {
            // 判断存在跨包引用的情况(该组件的引用路径不包含子包路径，就说明跨包引用了)
            if (subPackageRoot && !name.includes(subPackageRoot)) {
              if (process.env.UNI_OPT_TRACE) {
                console.warn('move module to main chunk:', moduleInfo.id, 'from', subPackageRoot, 'for component in main package:', name)
              }

              // 独立分包除外
              const independentRoot = independentSubpackageRoots.find(root => name.includes(root))
              if (!independentRoot) {
                return true
              }
            }
          }
          else {
            return hasMainPackageComponent(m, subPackageRoot)
          }
        }
      }
    }
    return false
  }

  // #endregion

  logger.info('[optimization] 分包优化插件已启用', !enableLogger)

  return {
    name: 'wechat-subpackages-optimization',
    enforce: 'post', // 控制执行顺序，post 保证在其他插件之后执行
    configResolved(config) {
      if (!platform.startsWith('mp')) {
        logger.warn('[optimization] 分包优化插件仅需在小程序平台启用，跳过', !enableLogger)
        return
      }

      const UNI_OPT_TRACE = process.env.UNI_OPT_TRACE === 'true'
      logger.info(`[optimization] 分包优化开启状态: ${UNI_OPT_TRACE}`, false)
      if (!UNI_OPT_TRACE)
        return

      const originalOutput = config.build.rollupOptions.output

      const createMergedManualChunks = (existingManualChunks?: ManualChunksOption): ManualChunksOption => {
        const existingManualChunkMap = existingManualChunks && typeof existingManualChunks === 'object'
          ? existingManualChunks
          : undefined

        const getExistingManualChunk = (moduleId: string, meta: ManualChunkMeta) => {
          if (typeof existingManualChunks === 'function') {
            return existingManualChunks(moduleId, meta)
          }

          if (existingManualChunkMap) {
            const normalizedModuleId = normalizePath(moduleId).split('?')[0]
            for (const [chunkName, moduleIds] of Object.entries(existingManualChunkMap)) {
              if (moduleIds.some((configuredModuleId) => {
                const normalizedConfiguredId = normalizePath(configuredModuleId).split('?')[0]
                return normalizedConfiguredId === normalizedModuleId
              })) {
                return chunkName
              }
            }
          }

          return undefined
        }

        // 合并已有的 manualChunks 配置
        const mergedManualChunks: ManualChunksOption = (id, meta) => {
          const existingResult = existingManualChunks ? getExistingManualChunk(id, meta) : undefined
          if (chunkPriority === 'user' && existingResult !== undefined) {
            recordModulePlacement(id, {
              chunk: existingResult ?? undefined,
              reason: 'existing-manual-chunk',
            })
            if (existingResult === 'common/vendor') {
              logOptimization('common-fallback', `${existingResult} <- ${id}`)
            }
            return existingResult
          }

          const normalizedId = normalizePath(id)
          const filename = normalizedId.split('?')[0]

          let mainFlag: false | string = false
          // 该模块是否被主包（含主包入口/页面/组件）静态引用，兜底分支据此决定归属
          let mainReferenced = false

          // #region ⚠️ 以下代码是分包优化的核心逻辑
          // 处理项目内的js,ts文件 | 兼容 json 文件，import json 会被处理成 js 模块
          // .vue?vue&type=script 组件脚本与 js/ts 同属可优化模块（uni 侧经 isVueJs 并入
          // common/vendor）。修复前只按去 query 的 filename 匹配扩展名，.vue 脚本永远
          // 不算可优化，分包组件的脚本逻辑因此始终留在主包 vendor。
          const isVueScriptModule = /\.n?vue\?/.test(normalizedId)
          const isOptimizableModule = (EXTNAME_JS_RE.test(filename) || isVueScriptModule)
            && (filename.startsWith(normalizePath(inputDir)) || filename.includes('node_modules'))

          if (isOptimizableModule) {
          // 如果这个资源只属于一个子包，并且其调用组件的不存在跨包调用的情况，那么这个模块就会被加入到对应的子包中。
            const moduleInfo = meta.getModuleInfo(id)
            if (moduleInfo) {
              const dependencyGraph = getStaticDependencyGraph(meta)
              const importersGraph = dependencyGraph.getDependencyGraph(id)
              const strategyAnalysis = getNodeModulesStrategyAnalysis(importersGraph, dependencyGraph)
              const { placement } = strategyAnalysis
              const currentNode = dependencyGraph.getNode(id)
              const newMatchSubPackages = new Set(placement.subpackages)
              mainReferenced = placement.isMainReferenced

              // Uni 的默认分包规则可能将根目录源码收敛到分包 vendor。
              // 该模块仍会被主包 chunk 静态引用时，会生成 common/vendor -> subpackage/vendor，
              // 微信运行时会报 "module ... is not defined"。插件优先模式下必须保留根目录源码在主包。
              if (
                currentNode.scope === 'main'
                && !currentNode.isVirtual
                && isSubpackageVendorChunk(existingResult ?? undefined, knownSubpackageRoots)
              ) {
                logOptimization('common-fallback', `common/vendor <- ${filename} [prevented-main-to-subpackage-require:${existingResult}]`)
                recordModulePlacement(id, {
                  chunk: 'common/vendor',
                  reason: 'prevented-main-to-subpackage-require',
                })
                return 'common/vendor'
              }

              let defaultChunk: string | undefined
              // 引用图谱中只找到一个子包的引用，并且没有出现主包的组件以及入口文件(main.{ts|js})，且没有被三方组件库引用，则说明只归属该子包
              // 只对 npm 依赖模块做自动判包：页面/组件脚本（.vue?）与项目源码留在主包
              // vendor。它们由 uni 的 per-file/entry chunk 承载，搬进分包会产生
              // 主包 -> 分包 的 chunk 环（rollup "Circular chunk"），实测使构建退化到
              // 十几分钟且运行期跨包 require 报错。
              const isNodeModulesModule = filename.includes('/node_modules/')
              if (nodeModulesStrategies.length === 0 && isNodeModulesModule && !placement.isEntry && !placement.isMainReferenced && newMatchSubPackages.size === 1 && !placement.hasMainComponent && !placement.hasNodeModuleComponent) {
                const subpackage = newMatchSubPackages.values().next().value
                defaultChunk = `${subpackage}/common/vendor`
              }

              const isMainSharedSource = currentNode.scope === 'main'
                && getMainSharedSourceClosure(dependencyGraph).has(currentNode.id)
              const isMainSharedPackage = currentNode.scope === 'node-modules'
                && mainSharedMatcher.matchesPackage(currentNode.nodeModulePackage)
              if (isMainSharedSource || isMainSharedPackage) {
                const reason = mainSharedMatcher.matchesModule(currentNode.normalizedId)
                  || isMainSharedPackage
                  ? 'main-shared'
                  : 'main-shared-dependency'
                logOptimization('common-fallback', `common/vendor <- ${filename} [${reason}]`)
                recordModulePlacement(id, {
                  chunk: 'common/vendor',
                  reason,
                  packageName: currentNode.nodeModulePackage,
                })
                return 'common/vendor'
              }

              // 配置了声明式策略后，自动判包（defaultChunk）收敛为仅策略驱动：
              // 策略未覆盖的模块维持 uni 原归属，避免无约束自动搬移引发
              // 主包/分包双向 chunk 循环（实测 50 条 Circular chunk，渲染退化到 30 分钟）。
              if (nodeModulesStrategies.length > 0 && (currentNode.scope === 'node-modules'
                || (currentNode.scope === 'subpackage' && filename.includes('/node_modules/')))) {
                const resolvedStrategy = resolveNodeModulesStrategy(
                  nodeModulesStrategies,
                  createNodeModulesStrategyContext({
                    id,
                    filename,
                    normalizedId,
                    moduleInfo,
                    graph: dependencyGraph,
                    importers: importersGraph,
                    analysis: strategyAnalysis,
                    defaultChunk,
                    resolveSubpackageGroup,
                  }),
                  knownSubpackageRoots,
                )
                if (resolvedStrategy) {
                  const { result: strategyResult, strategyName } = resolvedStrategy
                  strategyDecisions.push({
                    strategyName,
                    id,
                    packageName: currentNode.nodeModulePackage,
                    result: strategyResult,
                  })
                  recordModulePlacement(id, {
                    chunk: strategyResult.chunk,
                    subpackages: strategyResult.subpackages,
                    strategyName,
                    packageName: currentNode.nodeModulePackage,
                    reason: strategyResult.reason,
                    conflict: strategyResult.conflict && {
                      type: strategyResult.conflict.type,
                      message: strategyResult.conflict.message,
                    },
                  })
                  if (strategyResult.group) {
                    const groupPackages = strategyResult.move?.packages
                      ?? (currentNode.nodeModulePackage ? [currentNode.nodeModulePackage] : [])
                    for (const packageName of groupPackages) {
                      subpackageRegistry.addPackage(strategyResult.group, packageName)
                    }
                  }
                  const relocationPlan = createNodeModulesRelocationPlan(strategyResult, currentNode.nodeModulePackage)
                  if (relocationPlan) {
                    addNodeModulesRelocationPlan(relocationPlan)
                  }
                  if (strategyResult.conflict) {
                    logOptimization('common-fallback', `${strategyResult.conflict.message} <- ${filename}`)
                  }
                  else if (strategyResult.chunk !== undefined) {
                    const reason = strategyResult.reason ? ` reason=${strategyResult.reason}` : ''
                    logOptimization('moved', `${strategyResult.chunk} <- ${filename} [strategy:${strategyName}]${reason}`)
                    return strategyResult.chunk
                  }
                }
              }

              if (defaultChunk) {
                if (currentNode.scope === 'main') {
                  const targetRoot = defaultChunk.replace(/\/common\/vendor$/, '')
                  const violation = checkSubpackageSourceConvention(currentNode.normalizedId, targetRoot)
                  if (violation) {
                    const warningKey = `${violation.modulePath}->${violation.targetRoot}`
                    if (!conventionWarnings.has(warningKey)) {
                      conventionWarnings.add(warningKey)
                      logger.warn(
                        `[optimization][convention] ${violation.modulePath} 将进入 ${violation.targetRoot}，但源码不在 src/${violation.expectedPrefix} 下；建议移动到 ${violation.expectedPath}`,
                        !enableLogger,
                      )
                    }
                  }
                }
                logOptimization('moved', `${defaultChunk} <- ${filename}`)
                recordModulePlacement(id, {
                  chunk: defaultChunk,
                  subpackages: [defaultChunk.replace(/\/common\/vendor$/, '')],
                  reason: 'subpackage-only-importers',
                })
                return defaultChunk
              }
              mainFlag = id
            }
          }
          // #endregion

          // 调用已有的 manualChunks 配置 ｜ 此处必须考虑到原有的配置，是为了使 uniapp 原本的分包配置生效
          if (existingManualChunks) {
            const result = existingResult

            if (result === undefined) {
              const moduleInfo = meta.getModuleInfo(id)

              if (moduleInfo) {
                const clearId = moduleIdProcessor(moduleInfo.id)
                const fallbackScope = getStaticDependencyGraph(meta).getNode(moduleInfo.id).scope

                // 修复：分包组件门面（无 query 的 .vue）uniResult=undefined，rollup 默认
                // 把它跟进了主包引用链，而其 script/style 判给分包 vendor，形成
                // 主包vendor -> 分包vendor 循环（Circular chunk，渲染退化十几分钟）。
                // 显式按组件产物路径落 chunk，门面与 script/style 同包，壳 js 由 uni 对齐。
                if (nodeModulesStrategies.length === 0 && fallbackScope === 'subpackage' && filename.endsWith('.vue')) {
                  const facadeChunk = clearId.replace('/node_modules/', '/node-modules/')
                  logOptimization('moved', `${facadeChunk} <- ${filename} [subpackage-component-facade]`)
                  recordModulePlacement(id, {
                    chunk: facadeChunk,
                    reason: 'subpackage-component-facade',
                  })
                  return facadeChunk
                }
                const isMainReferenced = mainReferenced
                if (mainFlag === id && !moduleInfo.isEntry && fallbackScope === 'main') {
                  recordModulePlacement(id, {
                    chunk: clearId,
                    reason: 'main-source-fallback',
                  })
                  return clearId
                }

                // 修复：分包内模块（src/<分包>/node_modules 等，scope=subpackage）走到这里
                // 说明无法安全判给该分包（主包或多个分包在引用它）。按源码路径 clearId 落
                // chunk 会把文件放进分包目录，而主包 common/vendor 仍在 require 它 ——
                // 微信禁止主包同步 require 分包，启动即报错。保守回主包 vendor。
                if (nodeModulesStrategies.length === 0 && mainFlag === id && !moduleInfo.isEntry && fallbackScope === 'subpackage' && isMainReferenced) {
                  logOptimization('common-fallback', `common/vendor <- ${filename} [unsafe-subpackage-source-fallback]`)
                  recordModulePlacement(id, {
                    chunk: 'common/vendor',
                    reason: 'unsafe-subpackage-source-fallback',
                  })
                  return 'common/vendor'
                }
              }
            }

            if (result === 'common/vendor') {
              logOptimization('common-fallback', `${result} <- ${id}`)
              recordModulePlacement(id, {
                chunk: result ?? undefined,
                reason: 'existing-common-vendor',
              })
            }
            else if (result === undefined) {
              logOptimization('default', `Rollup 默认处理 <- ${id}`)
              recordModulePlacement(id, { reason: 'rollup-default' })
            }
            else {
              recordModulePlacement(id, {
                chunk: result ?? undefined,
                reason: 'existing-manual-chunk',
              })
            }
            return result
          }

          logOptimization('default', `Rollup 默认处理 <- ${id}`)
          recordModulePlacement(id, { reason: 'rollup-default' })
          return undefined
        }

        return mergedManualChunks
      }

      if (Array.isArray(originalOutput)) {
        originalOutput.forEach((output) => {
          output.manualChunks = createMergedManualChunks(output.manualChunks)
        })
      }
      else if (originalOutput) {
        originalOutput.manualChunks = createMergedManualChunks(originalOutput.manualChunks)
      }
      else {
        config.build.rollupOptions.output = {
          manualChunks: createMergedManualChunks(),
        }
      }
    },
    generateBundle(_options, bundle) {
      // [psy-diag] 定位「主包 chunk -> 分包 chunk」依赖的具体模块对：
      // 渲染期跨 chunk require 没有对应的静态 import 边（动态导入/插件注入等），
      const psyBundle = bundle as Record<string, { type: string, fileName: string, imports: string[], modules: Record<string, unknown> }>
      const psyChunkOfModule = new Map<string, string>()
      for (const psyChunk of Object.values(psyBundle)) {
        if (psyChunk.type !== 'chunk')
          continue
        for (const psyMid of Object.keys(psyChunk.modules || {})) psyChunkOfModule.set(psyMid, psyChunk.fileName)
      }
      for (const psyChunk of Object.values(psyBundle)) {
        if (psyChunk.type !== 'chunk')
          continue
        const fromSub = [...normalSubPackageRoots].some(r => psyChunk.fileName === r.replace(/\/$/, '') || psyChunk.fileName.startsWith(r))
        if (fromSub)
          continue
        for (const psyDep of psyChunk.imports || []) {
          const toSub = [...normalSubPackageRoots].some(r => psyDep === r.replace(/\/$/, '') || psyDep.startsWith(r))
          if (!toSub)
            continue
          logger.info(`[psy-diag] 主包 chunk ${psyChunk.fileName} -> 分包 chunk ${psyDep}`, false)
          const psyDepChunk = psyBundle[psyDep] as { modules: Record<string, unknown> } | undefined
          for (const psyMid of Object.keys(psyDepChunk?.modules || {})) {
            for (const psyImp of staticDependencyGraph?.getNode(psyMid)?.importers ?? []) {
              if (psyChunkOfModule.get(psyImp) === psyChunk.fileName) {
                const psyShort = (x: string) => x.slice(x.indexOf('psychology-mp') + 14)
                logger.info(`[psy-diag]   元凶 ${psyShort(psyImp)} => ${psyShort(psyMid)}`, false)
              }
            }
          }
        }
      }
      // Some uni-app builds do not call manualChunks. Build the graph from the
      // Rollup module context so report generation does not silently publish an empty graph.
      if (!staticDependencyGraph)
        getStaticDependencyGraph(this)
      logOptimizationCounts()
      getCoreDependencyGraphSnapshot()
    },
    buildStart() {
      staticDependencyGraph = undefined
      beforeDependencyGraphSnapshot = undefined
      planDependencyGraphSnapshot = undefined
      mainSharedSourceClosure = undefined
      modulePlacements.clear()
      nodeModulesStrategyAnalysisCache.clear()
      nodeModulesRelocationTargets.clear()
      experimentalReplicationWarnings.clear()
      experimentalReplicationTargets.clear()
      subpackageRegistry.reset()
      strategyDecisions.splice(0)
      conventionWarnings.clear()
      for (const category of Object.keys(logCounts) as LogCategory[]) {
        logCounts[category] = 0
      }
    },
    closeBundle() {
      // 尊重 manifest 的 optimization.subPackages 开关：关闭时组件搬移、分包注册
      // 与报告全部跳过，不得触碰构建产物。
      if (process.env.UNI_OPT_TRACE !== 'true') {
        return
      }

      if (nodeModulesRelocationTargets.size > 0) {
        const result = relocateNodeModulesPackages({
          distDir: getUniOutputDir(),
          plans: [...nodeModulesRelocationTargets.entries()].map(([packageName, target]) => ({
            packageName,
            subpackages: [...target.subpackages],
            dependencies: target.dependencies,
            mainCopy: target.mainCopy,
          })),
          log: message => logger.info(`[optimization][moved] ${message}`, !enableLogger),
        })
        logger.info(`[optimization][moved] node-modules relocated=${result.moved} removed=${result.removed} skipped=${result.skipped}`, !enableLogger)
      }

      for (const [packageName, subpackages] of experimentalReplicationTargets) {
        const mainCopyPath = path.join(getUniOutputDir(), 'node-modules', ...packageName.split('/'))
        const targetRoots = [...subpackages].join(', ')
        const state = fs.existsSync(mainCopyPath) ? 'retained main copy' : 'main copy missing after relocation'
        logger.warn(`[optimization][experimental][replicate] ${packageName}: ${state}; copied to ${targetRoots}`, !enableLogger)
      }

      const artifactGroups = normalizeArtifactGroups(artifacts).map(group => ({
        ...group,
        subpackage: resolveSubpackageGroup(group.id, group.subpackage),
      }))
      if (artifactGroups.length > 0) {
        const result = relocateArtifactGroups(getUniOutputDir(), artifactGroups)
        logger.info(
          `[optimization][moved] artifacts relocated=${result.moved} filesRewritten=${result.filesRewritten}`,
          !enableLogger,
        )
      }

      const records = subpackageRegistry.records()
      const overlay = applySubpackageOverlay(getUniOutputDir(), records)
      const added = records.filter(record => record.status === 'added')
      const reused = records.filter(record => record.status === 'reused')
      for (const record of records) {
        const label = record.status === 'added' ? 'auto-added' : 'reused'
        logger.info(`[pages][${label}] ${record.root} packages: ${record.packages.join(', ') || '(none)'}`, !enableLogger)
      }
      logger.info(
        `[pages][summary] groups=${records.length} added=${added.length} reused=${reused.length} conflicts=${strategyDecisions.filter(decision => !!decision.result.conflict).length}${overlay.updated ? ` appJson=${overlay.appJsonPath}` : ''}`,
        !enableLogger,
      )

      if (nodeModulesStrategies.length > 0) {
        const hits = new Map<string, { modules: Set<string>, packages: Set<string> }>()
        for (const decision of strategyDecisions) {
          const hit = hits.get(decision.strategyName) ?? { modules: new Set<string>(), packages: new Set<string>() }
          hit.modules.add(decision.id)
          if (decision.packageName) {
            hit.packages.add(decision.packageName)
          }
          hits.set(decision.strategyName, hit)
        }

        for (let index = 0; index < nodeModulesStrategies.length; index++) {
          const strategyName = nodeModulesStrategies[index].name ?? `strategy-${index + 1}`
          const hit = hits.get(strategyName)
          if (!hit) {
            logger.info(`[optimization][strategy] ${strategyName} 未命中任何 node_modules 模块`, !enableLogger)
            continue
          }
          const packages = [...hit.packages].join(', ') || '(unknown)'
          logger.info(
            `[optimization][strategy] ${strategyName} 命中 modules=${hit.modules.size} packages=${packages}`,
            !enableLogger,
          )
        }
      }

      // 报告默认关闭：未显式开启任何报告项时，不做 dist 全量扫描与序列化；
      // 开启时也以异步方式写出，绝不阻塞构建收尾。
      const psyReportEnabled = report.graph.source || report.graph.before || report.graph.plan
        || report.graph.after || report.graph.artifact || report.decisions
      if (!psyReportEnabled) {
        return
      }
      // [psy-report-skip]
      setTimeout(() => {
        try {
          const stages: OptimizationGraphStages = {
            ...(beforeDependencyGraphSnapshot ? { before: beforeDependencyGraphSnapshot } : {}),
            ...(planDependencyGraphSnapshot ? { plan: planDependencyGraphSnapshot } : {}),
            after: buildArtifactDependencyGraphSnapshot(getUniOutputDir()),
          }
          const sourceGraph = beforeDependencyGraphSnapshot ? toSourceDependencyGraph(beforeDependencyGraphSnapshot) : undefined
          const artifactGraph = stages.after
          emitOptimizationReports({
            rootDir: getRootDir(),
            options: report,
            graph: planDependencyGraphSnapshot,
            sourceGraph,
            provenance: sourceGraph && planDependencyGraphSnapshot && artifactGraph
              ? buildDependencyProvenanceReport(sourceGraph, planDependencyGraphSnapshot, artifactGraph)
              : undefined,
            stages,
            decisions: strategyDecisions,
          })
        }
        catch (psyError) {
          logger.warn(`[report] 报告生成失败（不影响构建产物）: ${psyError instanceof Error ? psyError.message : String(psyError)}`)
        }
      }, 0)
    },
  }
}

export default SubPackagesOptimization
