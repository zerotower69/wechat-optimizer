import type { DependencyProvenanceReport, SourceDependencyGraph } from '@kaitow/wechat-optimizer-core'
import type { BuildOptions, IndexHtmlTransformContext, ModuleNode, Plugin, splitVendorChunk } from 'vite'
import type { ArtifactDependencyGraphSnapshot } from './utils/uniapp/artifact-dependency-graph'
import type { PackageManagerDetection } from './utils/uniapp/package-manager'
import type { StaticDependencyGraph, StaticDependencyGraphSnapshot, StaticDependencyNode } from './utils/uniapp/static-dependency-graph'

export type Prettify<T> = {
  [K in keyof T]: T[K]
} & {}

// #region Rollup 相关类型定义获取
type ExtractOutputOptions<T> = T extends (infer U)[] ? U : T extends undefined ? never : T
export type OutputOptions = ExtractOutputOptions<Exclude<BuildOptions['rollupOptions'], undefined>['output']>

export type ManualChunksOption = OutputOptions['manualChunks']
export type RenderDynamicImportOptions = Parameters<Plugin['renderDynamicImport']>[0]
export type ModuleInfo = Pick<
  Exclude<ModuleNode['info'], undefined>,
'id' | 'meta' | 'importers' | 'importedIds' | 'importedIdResolutions' | 'dynamicImporters' | 'dynamicallyImportedIds' | 'dynamicallyImportedIdResolutions'
> & { isMain?: boolean }

type GetManualChunk = ReturnType<typeof splitVendorChunk>
export type ManualChunkMeta = Parameters<GetManualChunk>['1']

export type OutputChunk = Exclude<IndexHtmlTransformContext['chunk'], undefined>
// #endregion

export interface ISubPkgsInfo {
  root: string
  independent: boolean
}

export type FeatureName = 'packageSplit' | 'asyncImport' | 'asyncComponent'
export type LogCategory = 'moved' | 'common-fallback' | 'default' | 'uni-skipped'

export interface LoggerOptions {
  /**
   * 需要通过 `console.debug` 输出的日志分类。
   *
   * @description 数组元素限定为 `moved`、`common-fallback`、`default`、`uni-skipped`。默认空数组。
   * @default []
   */
  debug?: readonly LogCategory[]
  /**
   * 是否在每个 Rollup 输出完成后打印各分类的计数汇总。
   *
   * @default true
   */
  summary?: boolean
}

export interface OptimizerOptions {
  features?: Prettify<Partial<Record<FeatureName, boolean>>>
  /**
   * 已有 Rollup `manualChunks` 规则与插件分包规则的优先级。
   *
   * @description 默认 `user`，确保用户自定义规则可以覆盖插件的自动归属；设为 `plugin` 时，插件仅对子包专属模块优先分包，再回退到用户规则。
   */
  chunkPriority?: 'optimizer' | 'user'
  /** 明确保留在主包的源码模块或 npm 依赖。 */
  mainPackage?: MainPackageOptions
  /** 实验性能力，默认关闭。 */
  experimental?: ExperimentalOptions
  /** 构建产物目录的可选分包策略，未配置时不搬迁产物目录。 */
  artifacts?: ArtifactOptions
  /**
   * node_modules 模块的自定义分包策略。
   *
   * @description 未配置时保持现有自动分包逻辑；策略返回 chunk 名称后会覆盖默认归属，返回 undefined 则继续默认逻辑。
   */
  dependencies?: DependenciesOptions
  /**
   * 静态依赖图和策略决策报告。
   *
   * @description 默认不落盘；传入 `true` 时写入插件缓存目录，也可以指定 JSON 输出路径。
   */
  report?: ReportOptions
}

/**
 * 旧版插件功能开关，保留用于兼容已有 `vite.config.*` 配置。
 * 新项目优先使用 `features`。
 */
export interface LegacyEnableOptions {
  'optimization'?: boolean
  'async-import'?: boolean
  'async-component'?: boolean
}

/**
 * 旧版优化配置，保留字段以避免升级时破坏配置加载。
 */
export interface LegacyOptimizationOptions {
  normalizeVueEntityModule?: boolean
}

export interface DependenciesOptions {
  /**
   * 一个策略或按顺序执行的多个策略；第一个返回结果的策略生效。
   */
  strategy?: Strategy | readonly Strategy[]
  exclude?: readonly string[]
  shared?: readonly string[]
}

export interface MainPackageOptions {
  /** 相对于 src/ 的源码模块路径，例如 hooks/useBindPhoneGuide.ts。 */
  readonly modules?: readonly string[]
  /** 明确保留在主包 common/vendor 的 npm 包名。 */
  readonly dependencies?: readonly string[]
}

export interface ExperimentalOptions {
  /**
   * 实验性：node_modules 主包保留 + 分包复制。
   * 仅对已被策略迁移到分包的包生效，默认关闭。
   */
  readonly copyToSubpackages?: readonly string[]
}

export interface ArtifactOptions {
  /** 将输出目录中的静态产物目录整体迁移到指定分包。 */
  readonly groups?: readonly ArtifactGroup[]
}

export interface ArtifactGroup {
  /** 策略标识，用于日志和分包登记。 */
  readonly id: string
  /** 相对于微信输出目录的目录，例如 wxcomponents/shop-decoration-sdk。 */
  readonly paths: readonly string[]
  /** 目标分包根目录；省略时根据 id 推导。 */
  readonly subpackage?: string
}

/** 多个 node_modules 包共享一个逻辑分组和目标分包。 */
export interface StrategyGroup {
  readonly id: string
  readonly dependencies: readonly string[]
  /** 可选的显式分包根；省略时由插件复用或自动生成。 */
  readonly subpackage?: string
  /** 分组内所有包共用的产物迁移策略。 */
  readonly move?: MoveOptions
}

export interface StrategyOptions {
  name?: string
  /** 一个分组可以包含多个 npm 依赖。 */
  groups?: readonly StrategyGroup[]
}

export interface ReportOptions {
  graph?: boolean | {
    source?: boolean
    before?: boolean
    plan?: boolean
    after?: boolean
    artifact?: boolean
  }
  decisions?: boolean
  onGraph?: (snapshot: StaticDependencyGraphSnapshot) => void
  onSourceGraph?: (snapshot: SourceDependencyGraph) => void
  onGraphStages?: (stages: OptimizationGraphStages) => void
  onArtifactGraph?: (snapshot: ArtifactDependencyGraphSnapshot) => void
  onProvenance?: (report: DependencyProvenanceReport) => void
  onDecisions?: (decisions: readonly StrategyDecision[]) => void
}

export interface OptimizationGraphStages {
  before?: StaticDependencyGraphSnapshot
  plan?: StaticDependencyGraphSnapshot
  after?: ArtifactDependencyGraphSnapshot
}

export interface ModuleGroup {
  readonly packageName?: string
  readonly modules: readonly StaticDependencyNode[]
}

export interface StrategyContext {
  readonly id: string
  readonly filename: string
  readonly normalizedId: string
  readonly moduleInfo: ModuleInfo
  /** 当前正被 Rollup 询问归属的模块。 */
  readonly current: StaticDependencyNode
  readonly graph: StaticDependencyGraph
  readonly packageManager: PackageManagerDetection
  readonly importers: readonly string[]
  readonly groups: {
    readonly subpackages: ReadonlySet<string>
    readonly main: readonly StaticDependencyNode[]
    readonly nodeModules: readonly StaticDependencyNode[]
    readonly nodeModulePackages: ReadonlyMap<string, readonly StaticDependencyNode[]>
    readonly nodeModuleGroups: readonly ModuleGroup[]
    readonly mainComponents: ReadonlySet<string>
    readonly nodeModulesComponents: ReadonlySet<string>
    readonly isEntry: boolean
  }
  /** 已归一化的模块归属结论，供策略直接消费。 */
  readonly placement: {
    readonly subpackages: readonly string[]
    readonly isMainReferenced: boolean
    readonly hasMainComponent: boolean
    readonly hasNodeModuleComponent: boolean
    readonly isEntry: boolean
  }
  readonly defaultChunk?: string
  /** 根据逻辑分组解析或创建目标分包根。 */
  readonly resolveSubpackageGroup?: (groupId: string, explicitRoot?: string) => string
  readonly getNode: (id: string) => StaticDependencyNode
  readonly getDependencyGraph: (id: string) => readonly string[]
}

export type MoveDependencyMode = 'direct' | 'static'
export type MainCopyPolicy = 'keep' | 'removeIfUnused'

export interface MoveOptions {
  /** 需要搬迁的完整包集合；设置后不会隐式包含当前包。 */
  readonly packages?: readonly string[]
  /** 是否将当前模块所属包加入搬迁计划；省略时由 `packages` 是否存在决定。 */
  readonly includeCurrentPackage?: boolean
  /** 在 `packages` 或当前包基础上追加的包。 */
  readonly additionalPackages?: readonly string[]
  /** 覆盖策略结果的目标分包；省略时使用结果的 `subpackages`。 */
  readonly subpackages?: readonly string[]
  /** 是否扫描构建产物中的 JS/JSON 静态引用并搬迁其传递依赖。 */
  readonly dependencies?: MoveDependencyMode
  /** 主包源副本的清理策略。 */
  readonly mainCopy?: MainCopyPolicy
}

export interface StrategyConflict {
  readonly strategyName: string
  readonly effective: false
  readonly packageName?: string
  readonly message: string
}

export interface StrategyResult {
  readonly chunk?: string
  readonly subpackages?: readonly string[]
  /** 命中的逻辑分组，供分包注册和构建报告使用。 */
  readonly group?: string
  /** 策略无法安全决定归属时的结构化冲突信息。 */
  readonly conflict?: {
    readonly type: string
    readonly packageName?: string
    readonly groups?: readonly string[]
    readonly message: string
  }
  readonly move?: MoveOptions
  readonly conflicts?: readonly StrategyConflict[]
  /** 用于诊断报告的策略命中原因。 */
  readonly reason?: string
}

export type StrategyResolveResult = string | StrategyResult | undefined

export interface Strategy {
  readonly name?: string
  readonly resolve: (context: StrategyContext) => StrategyResolveResult
}

export interface StrategyDecision {
  readonly strategyName: string
  readonly id: string
  readonly packageName?: string
  readonly result: StrategyResult
}

export interface IOptions extends OptimizerOptions {
  /** 是否启用优化器，默认启用；只有显式传入 false 才会关闭。 */
  enabled?: boolean
  /** 相对于项目根目录的 `inspector.config.*` 路径。 */
  configFile?: string
  /** @deprecated 请迁移到 `features`；当新字段未配置时作为回退。 */
  enable?: LegacyEnableOptions
  /** @deprecated 兼容旧版配置字段。 */
  optimization?: LegacyOptimizationOptions
  /**
   * 日志控制，默认不启用。
   *
   * @description 支持 `true`、`false` 或对象配置；对象默认开启普通日志，详细日志通过 `debug` 控制，计数汇总通过 `summary` 控制。
   */
  logger?: boolean | LoggerOptions
  /**
   * 日志落盘
   * ---
   * 如果启用则会在 `node_modules/.cache/[项目名称]` 下生成 `logs.log` 日志文件, 也可以传入字符串自定义日志文件路径、名称
   */
  logToFile?: boolean | string
}
