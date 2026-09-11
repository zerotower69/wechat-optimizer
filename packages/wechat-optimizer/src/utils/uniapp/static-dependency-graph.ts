import type { SourceDependencyGraph } from '@kaitow/wechat-optimizer-core'
import type { ManualChunkMeta } from '../../type'
import type { PackageManagerDetection } from './package-manager'
import { createHash } from 'node:crypto'
import { parseVirtualModule } from './virtual'

export type StaticDependencyScope = 'main' | 'subpackage' | 'node-modules'
export type StaticDependencyLinkType = 'static' | 'dynamic'
export type OptimizationGraphStage = 'before' | 'plan' | 'after'

export interface StaticDependencyClassification {
  scope: StaticDependencyScope
  subpackageRoot?: string
  nodeModulePackage?: string
  isVirtual: boolean
  virtualType?: 'page' | 'component'
}

export interface StaticDependencyNode {
  id: string
  normalizedId: string
  scope: StaticDependencyScope
  subpackageRoot?: string
  nodeModulePackage?: string
  isVirtual: boolean
  virtualType?: 'page' | 'component'
  isEntry: boolean
  importers: readonly string[]
  importedIds: readonly string[]
  dynamicallyImportedIds: readonly string[]
}

export interface StaticDependencyPlacement {
  readonly chunk?: string
  readonly subpackages?: readonly string[]
  readonly strategyName?: string
  readonly packageName?: string
  readonly reason?: string
  readonly conflict?: {
    readonly type: string
    readonly message: string
  }
}

export interface StaticDependencyLink {
  source: string
  target: string
  type: StaticDependencyLinkType
}

export interface StaticDependencyGraphSnapshot {
  readonly schemaVersion?: 1
  readonly stage?: OptimizationGraphStage
  nodes: StaticDependencyNode[]
  links: StaticDependencyLink[]
  nodeModules: string[]
  nodeModulePackages: Record<string, string[]>
  packageManager: PackageManagerDetection
  readonly placements?: Record<string, StaticDependencyPlacement>
}

export interface StaticDependencyGraphOptions {
  normalizeId: (id: string) => string
  classify: (id: string, normalizedId: string) => StaticDependencyClassification
  packageManager?: PackageManagerDetection
}

/**
 * 构建一次 Rollup 模块图的静态索引，并缓存 importer 闭包。
 *
 * 该索引同时保留主包、分包和 node-modules 的边界，后续可直接转换为可视化快照。
 */
export class StaticDependencyGraph {
  private readonly meta: Pick<ManualChunkMeta, 'getModuleIds' | 'getModuleInfo'>
  private readonly options: StaticDependencyGraphOptions
  private readonly nodeMap = new Map<string, StaticDependencyNode>()
  private readonly importerGraphCache = new Map<string, readonly string[]>()
  private readonly staticDependencyGraphCache = new Map<string, readonly string[]>()
  private readonly nodeModules = new Set<string>()
  private readonly nodeModulePackages = new Map<string, Set<string>>()
  private readonly packageManager: PackageManagerDetection

  constructor(
    meta: Pick<ManualChunkMeta, 'getModuleIds' | 'getModuleInfo'>,
    options: StaticDependencyGraphOptions,
  ) {
    this.meta = meta
    this.options = options
    this.packageManager = options.packageManager ?? {
      name: 'unknown',
      source: 'unknown',
      rootDir: '',
      evidence: [],
    }

    for (const id of meta.getModuleIds()) {
      this.ensureNode(id)
    }
  }

  getNode(id: string): StaticDependencyNode {
    return this.ensureNode(id)
  }

  getNodeModules(): ReadonlySet<string> {
    return this.nodeModules
  }

  getNodes(): readonly StaticDependencyNode[] {
    return [...this.nodeMap.values()]
  }

  getPackageManager(): PackageManagerDetection {
    return this.packageManager
  }

  getImporterGraphCacheSize(): number {
    return this.importerGraphCache.size
  }

  getStaticDependencyGraphCacheSize(): number {
    return this.staticDependencyGraphCache.size
  }

  /** 获取某个模块及其全部 importer，重复请求命中缓存。 */
  getDependencyGraph(startId: string): readonly string[] {
    const cached = this.importerGraphCache.get(startId)
    if (cached) {
      return cached
    }

    const visited = new Set<string>()
    const pending = [startId]
    while (pending.length > 0) {
      const currentId = pending.pop()!
      if (visited.has(currentId)) {
        continue
      }

      visited.add(currentId)
      const node = this.ensureNode(currentId)
      for (const importer of node.importers) {
        if (!visited.has(importer)) {
          pending.push(importer)
        }
      }
    }

    const result = Object.freeze([...visited])
    this.importerGraphCache.set(startId, result)
    return result
  }

  /** 获取某个模块及其全部静态依赖，动态导入不会进入闭包。 */
  getStaticDependencyClosure(startId: string): readonly string[] {
    const cached = this.staticDependencyGraphCache.get(startId)
    if (cached) {
      return cached
    }

    const visited = new Set<string>()
    const pending = [startId]
    while (pending.length > 0) {
      const currentId = pending.pop()!
      if (visited.has(currentId)) {
        continue
      }

      visited.add(currentId)
      const node = this.ensureNode(currentId)
      for (const dependency of node.importedIds) {
        if (!visited.has(dependency)) {
          pending.push(dependency)
        }
      }
    }

    const result = Object.freeze([...visited])
    this.staticDependencyGraphCache.set(startId, result)
    return result
  }

  /** 输出不含 Map/Set 的静态快照，供报告或可视化层消费。 */
  toSnapshot(stage: OptimizationGraphStage = 'before', placements?: Record<string, StaticDependencyPlacement>): StaticDependencyGraphSnapshot {
    const links: StaticDependencyLink[] = []
    const linkKeys = new Set<string>()

    for (const node of this.nodeMap.values()) {
      for (const target of node.importedIds) {
        this.ensureNode(target)
        this.addLink(links, linkKeys, { source: node.id, target, type: 'static' })
      }
      for (const target of node.dynamicallyImportedIds) {
        this.ensureNode(target)
        this.addLink(links, linkKeys, { source: node.id, target, type: 'dynamic' })
      }
    }

    return {
      schemaVersion: 1,
      stage,
      nodes: [...this.nodeMap.values()],
      links,
      nodeModules: [...this.nodeModules],
      nodeModulePackages: Object.fromEntries(
        [...this.nodeModulePackages.entries()].map(([packageName, ids]) => [packageName, [...ids]]),
      ),
      packageManager: this.packageManager,
      placements,
    }
  }

  private addLink(links: StaticDependencyLink[], linkKeys: Set<string>, link: StaticDependencyLink) {
    const key = `${link.type}:${link.source}->${link.target}`
    if (linkKeys.has(key)) {
      return
    }
    linkKeys.add(key)
    links.push(link)
  }

  private ensureNode(id: string): StaticDependencyNode {
    const existing = this.nodeMap.get(id)
    if (existing) {
      return existing
    }

    const moduleInfo = this.meta.getModuleInfo(id)
    const normalizedId = this.options.normalizeId(id)
    const classification = this.options.classify(id, normalizedId)
    const node: StaticDependencyNode = {
      id,
      normalizedId,
      scope: classification.scope,
      subpackageRoot: classification.subpackageRoot,
      nodeModulePackage: classification.nodeModulePackage,
      isVirtual: classification.isVirtual,
      virtualType: classification.virtualType,
      isEntry: !!moduleInfo?.isEntry,
      importers: [...new Set(moduleInfo?.importers ?? [])],
      importedIds: [...new Set(moduleInfo?.importedIds ?? [])],
      dynamicallyImportedIds: [...new Set(moduleInfo?.dynamicallyImportedIds ?? [])],
    }

    this.nodeMap.set(id, node)
    if (node.scope === 'node-modules') {
      this.nodeModules.add(id)
      if (node.nodeModulePackage) {
        const packageModules = this.nodeModulePackages.get(node.nodeModulePackage) ?? new Set<string>()
        packageModules.add(id)
        this.nodeModulePackages.set(node.nodeModulePackage, packageModules)
      }
    }
    return node
  }
}

/** 从路径中提取最后一层 node_modules 对应的真实包名，兼容 pnpm 的嵌套路径。 */
export function getNodeModulePackage(normalizedId: string): string | undefined {
  const marker = 'node_modules/'
  const markerIndex = normalizedId.lastIndexOf(marker)
  if (markerIndex === -1) {
    return undefined
  }

  const segments = normalizedId.slice(markerIndex + marker.length).split('/')
  if (segments[0]?.startsWith('@') && segments[1]) {
    return `${segments[0]}/${segments[1]}`
  }
  return segments[0] || undefined
}

export function createStaticDependencyGraph(
  meta: Pick<ManualChunkMeta, 'getModuleIds' | 'getModuleInfo'>,
  options: StaticDependencyGraphOptions,
): StaticDependencyGraph {
  return new StaticDependencyGraph(meta, options)
}

export function toSourceDependencyGraph(snapshot: StaticDependencyGraphSnapshot): SourceDependencyGraph {
  const diagnostics: unknown[] = []
  const nodes = snapshot.nodes.map((node) => {
    const virtualResult = node.isVirtual ? parseVirtualModule(node.id) : undefined
    const virtual = virtualResult?.descriptor
    if (virtualResult?.diagnostics.length)
      diagnostics.push(...virtualResult.diagnostics)
    const unresolved = virtualResult?.diagnostics[0]
    return {
      id: node.id,
      kind: virtual?.type ?? (node.scope === 'node-modules' ? 'npm-package-module' : 'source-file'),
      name: virtual?.filepath ?? node.normalizedId,
      scope: node.scope,
      source: virtual?.filepath ?? node.normalizedId,
      packageName: node.nodeModulePackage,
      unresolvedReason: unresolved ? 'virtual-module-payload-invalid' as const : undefined,
      unresolvedMessage: unresolved?.message,
      metadata: {
        isEntry: node.isEntry,
        subpackageRoot: virtual?.independentRoot ?? node.subpackageRoot,
        virtualType: virtual?.type ?? node.virtualType,
        virtualProtocol: virtual?.protocol,
        independent: !!virtual?.independentRoot,
      },
    }
  }).sort((left, right) => left.id.localeCompare(right.id))
  const relations = snapshot.links.map(link => ({
    id: `${link.type}:${link.source}->${link.target}`,
    kind: link.type === 'dynamic' ? 'dynamic-import' : 'static-import',
    sourceId: link.source,
    targetId: link.target,
    dynamic: link.type === 'dynamic',
  })).sort((left, right) => left.id.localeCompare(right.id))
  const fingerprint = createHash('sha256').update(JSON.stringify({ nodes, relations })).digest('hex')
  return {
    schemaVersion: 1,
    stage: snapshot.stage ?? 'before',
    nodes,
    relations,
    fingerprint,
    diagnostics,
    placements: snapshot.placements,
  }
}
