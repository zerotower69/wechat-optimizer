import type { ModuleInfo, StrategyContext } from '../../type'
import type { StaticDependencyGraph, StaticDependencyNode } from './static-dependency-graph'

export interface NodeModulesStrategyAnalysis {
  readonly groups: StrategyContext['groups']
  readonly placement: StrategyContext['placement']
}

function isVueComponent(node: StaticDependencyNode) {
  return node.normalizedId.endsWith('.vue') || node.normalizedId.endsWith('.nvue')
}

function normalizeSubpackage(value: string) {
  return value.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
}

export function analyzeNodeModulesStrategyImporters(importers: readonly string[], graph: StaticDependencyGraph): NodeModulesStrategyAnalysis {
  const nodes = importers.map(importer => graph.getNode(importer))
  const subpackages = new Set(nodes
    .map(node => node.subpackageRoot)
    .filter((subpackage): subpackage is string => !!subpackage))
  const main = nodes.filter(node => node.scope === 'main')
  const nodeModules = nodes.filter(node => node.scope === 'node-modules')
  const mainComponents = new Set(main.filter(isVueComponent).map(node => node.normalizedId))
  const nodeModulesComponents = new Set(nodeModules.filter(isVueComponent).map(node => node.normalizedId))
  const nodeModulePackages = new Map<string, readonly StaticDependencyNode[]>()

  for (const node of nodeModules) {
    const packageName = node.nodeModulePackage ?? '(unknown)'
    nodeModulePackages.set(packageName, Object.freeze([
      ...(nodeModulePackages.get(packageName) ?? []),
      node,
    ]))
  }

  return {
    groups: Object.freeze({
      subpackages,
      main: Object.freeze(main),
      nodeModules: Object.freeze(nodeModules),
      nodeModulePackages,
      nodeModuleGroups: Object.freeze([...nodeModulePackages.entries()].map(([packageName, modules]) => ({
        packageName: packageName === '(unknown)' ? undefined : packageName,
        modules,
      }))),
      mainComponents,
      nodeModulesComponents,
      isEntry: main.some(node => node.isEntry),
    }),
    placement: Object.freeze({
      subpackages: Object.freeze([...subpackages].map(normalizeSubpackage)),
      isMainReferenced: main.length > 0,
      hasMainComponent: mainComponents.size > 0,
      hasNodeModuleComponent: nodeModulesComponents.size > 0,
      isEntry: main.some(node => node.isEntry),
    }),
  }
}

export function createNodeModulesStrategyContext(options: {
  id: string
  filename: string
  normalizedId: string
  moduleInfo: ModuleInfo
  graph: StaticDependencyGraph
  importers: readonly string[]
  analysis: NodeModulesStrategyAnalysis
  defaultChunk?: string
  resolveSubpackageGroup?: (groupId: string, explicitRoot?: string) => string
}): StrategyContext {
  const current = options.graph.getNode(options.id)
  return Object.freeze({
    id: options.id,
    filename: options.filename,
    normalizedId: options.normalizedId,
    moduleInfo: options.moduleInfo,
    current,
    graph: options.graph,
    packageManager: options.graph.getPackageManager(),
    importers: options.importers,
    groups: options.analysis.groups,
    placement: options.analysis.placement,
    defaultChunk: options.defaultChunk,
    resolveSubpackageGroup: options.resolveSubpackageGroup,
    getNode: (moduleId: string) => options.graph.getNode(moduleId),
    getDependencyGraph: (moduleId: string) => options.graph.getDependencyGraph(moduleId),
  })
}
