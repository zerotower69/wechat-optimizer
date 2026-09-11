import type { VisualizationLink, VisualizationNode, VisualizationStage } from './report'

export interface IndexedModule extends VisualizationNode {
  packageRoot: string
  group: string
  relationCount: number
  sourceNodeId: string
}

export interface ModuleGroup {
  modules: IndexedModule[]
}

export interface ModulePackage {
  groups: Record<string, ModuleGroup>
}

export interface ModuleRelation {
  key: string
  source: string
  target: string
  sourcePackage: string
  targetPackage: string
  type: string
  referenceType: string
  request: string
  unresolved: boolean
  unresolvedReason?: 'not-in-report'
  unresolvedMessage?: string
}

export interface ModuleIndex {
  packages: Record<string, ModulePackage>
  modulesById: Record<string, IndexedModule>
  inboundByModule: Record<string, ModuleRelation[]>
  outboundByModule: Record<string, ModuleRelation[]>
  crossPackageRelations: Record<string, ModuleRelation[]>
  unresolvedRelations: ModuleRelation[]
}

type NodeWithModuleMetadata = Omit<VisualizationNode, 'packageName' | 'subpackage'> & {
  id: string
  packageName?: string | null
  subpackage?: string | null
}

type LinkWithMetadata = Omit<VisualizationLink, 'source' | 'target' | 'type' | 'referenceType' | 'request'> & {
  source: string | { id?: string | null }
  target: string | { id?: string | null }
  type?: string | null
  referenceType?: string | null
  request?: string | null
}

export function buildModuleIndex(stage: VisualizationStage): ModuleIndex {
  const packages: Record<string, ModulePackage> = {}
  const modulesById: Record<string, IndexedModule> = {}
  const inboundByModule: Record<string, ModuleRelation[]> = {}
  const outboundByModule: Record<string, ModuleRelation[]> = {}
  const crossPackageRelations: Record<string, ModuleRelation[]> = {}
  const unresolvedRelations: ModuleRelation[] = []
  const relationKeys = new Set<string>()

  for (const sourceNode of stage.nodes ?? []) {
    const node = sourceNode as NodeWithModuleMetadata
    const packageRoot = node.subpackage ?? 'main'
    const group = getGroupName(node, packageRoot)
    const indexedModule = {
      ...node,
      packageRoot,
      group,
      relationCount: 0,
      sourceNodeId: node.id,
    } as IndexedModule

    modulesById[node.id] = indexedModule
    inboundByModule[node.id] ??= []
    outboundByModule[node.id] ??= []
    packages[packageRoot] ??= { groups: {} }
    packages[packageRoot].groups[group] ??= { modules: [] }
    packages[packageRoot].groups[group].modules.push(indexedModule)
  }

  for (const sourceLink of stage.links ?? []) {
    const link = sourceLink as LinkWithMetadata
    const source = getEndpointId(link.source)
    const target = getEndpointId(link.target)
    const type = link.type ?? 'static'
    const referenceType = link.referenceType ?? 'unknown'
    const request = link.request ?? ''
    const key = `${type}:${referenceType}:${source}->${target}:${request}`

    if (relationKeys.has(key)) {
      continue
    }
    relationKeys.add(key)

    const sourceModule = modulesById[source]
    const targetModule = modulesById[target]
    const sourcePackage = sourceModule?.packageRoot ?? 'main'
    const targetPackage = targetModule?.packageRoot ?? 'main'
    const relation: ModuleRelation = {
      key,
      source,
      target,
      sourcePackage,
      targetPackage,
      type,
      referenceType,
      request,
      unresolved: !sourceModule || !targetModule,
      unresolvedReason: !sourceModule || !targetModule ? 'not-in-report' : undefined,
      unresolvedMessage: !sourceModule || !targetModule
        ? `关系端点未出现在当前阶段报告中${!sourceModule && !targetModule ? '' : !sourceModule ? '：来源节点缺失' : '：目标节点缺失'}`
        : undefined,
    }

    if (sourceModule) {
      outboundByModule[source] ??= []
      outboundByModule[source].push(relation)
    }
    if (targetModule) {
      inboundByModule[target] ??= []
      inboundByModule[target].push(relation)
    }
    if (sourcePackage !== targetPackage) {
      const packageKey = `${sourcePackage}->${targetPackage}`
      crossPackageRelations[packageKey] ??= []
      crossPackageRelations[packageKey].push(relation)
    }
    if (relation.unresolved) {
      unresolvedRelations.push(relation)
    }
  }

  for (const [moduleId, module] of Object.entries(modulesById)) {
    module.relationCount = (inboundByModule[moduleId]?.length ?? 0) + (outboundByModule[moduleId]?.length ?? 0)
  }

  return {
    packages,
    modulesById,
    inboundByModule,
    outboundByModule,
    crossPackageRelations,
    unresolvedRelations,
  }
}

export const createModuleIndex = buildModuleIndex

function getGroupName(node: NodeWithModuleMetadata, packageRoot: string): string {
  const normalizedId = normalizePath(node.id)
  const isNodeModules
    = node.packageName != null || normalizedId.split('/').includes('node_modules')

  if (isNodeModules) {
    return node.packageName ?? 'node_modules'
  }

  const normalizedPackageRoot = normalizePath(packageRoot)
  const relativePath
    = normalizedPackageRoot !== 'main'
      && (normalizedId === normalizedPackageRoot || normalizedId.startsWith(`${normalizedPackageRoot}/`))
      ? normalizedId.slice(normalizedPackageRoot.length + 1)
      : normalizedId

  return relativePath.split('/').find(Boolean) ?? packageRoot
}

function getEndpointId(endpoint: LinkWithMetadata['source']): string {
  if (typeof endpoint === 'string') {
    return endpoint
  }
  return endpoint.id ?? ''
}

function normalizePath(value: string): string {
  return value.split('\\').join('/').replace(/^\/+|\/+$/g, '')
}
