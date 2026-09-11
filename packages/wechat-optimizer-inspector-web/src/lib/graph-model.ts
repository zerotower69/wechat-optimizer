export interface GraphStageNode {
  id: string
  label?: string
  scope?: string
  subpackage?: string
  packageName?: string
  extension?: string
  chunk?: string
  isEntry?: boolean
  unresolvedReason?: string
  unresolvedMessage?: string
}

export interface GraphStageLink {
  source: string
  target: string
  type?: string
  referenceType?: string
  request?: string
}

export interface GraphStageReport {
  stage: 'before' | 'plan' | 'after'
  nodes: GraphStageNode[]
  links: GraphStageLink[]
  diagnostics: unknown[]
  summary?: {
    nodes: number
    links: number
    packages: number
    subpackages: number
    duplicatePackages: number
  }
}

export type ExplorerKind = 'main' | 'subpackage' | 'third-party'

export interface ExplorerItem {
  key: string
  label: string
  count: number
}

export interface ExplorerGroup {
  kind: ExplorerKind
  label: string
  items: ExplorerItem[]
}

export interface LayoutGraphNode extends GraphStageNode {
  label: string
  x: number
  y: number
  lane: ExplorerKind
  dimmed: boolean
}

export interface GraphViewModel {
  stage: GraphStageReport['stage']
  groups: ExplorerGroup[]
  selectedGroup: string
  nodes: LayoutGraphNode[]
  links: GraphStageLink[]
  width: number
  height: number
}

export interface GraphViewOptions {
  selectedGroup?: string
  selectedNodeId?: string
  query?: string
  maxNodes?: number
}

const GROUP_LABELS: Record<ExplorerKind, string> = {
  'main': '主包',
  'subpackage': '分包',
  'third-party': '第三方依赖',
}

/** 将 Bridge 返回的标准化阶段报告转换成适合 TSX 视图渲染的稳定模型。 */
export function createGraphViewModel(stage: GraphStageReport, options: GraphViewOptions = {}): GraphViewModel {
  const allGroups = createExplorerGroups(stage.nodes)
  const subpackageItems = allGroups.find(group => group.kind === 'subpackage')?.items ?? []
  const defaultSelection = subpackageItems.find(item => item.key === 'pages-client')?.key
    ?? [...subpackageItems].sort((left, right) => right.count - left.count)[0]?.key
    ?? allGroups[0]?.items[0]?.key
    ?? ''
  const selectedGroup = options.selectedGroup && hasGroup(allGroups, options.selectedGroup)
    ? options.selectedGroup
    : defaultSelection
  const visibleIds = collectFocusedNodeIds(stage, selectedGroup, options.selectedNodeId, options.maxNodes ?? 16)
  const visibleNodes = stage.nodes.filter(node => visibleIds.has(node.id))
  const links = stage.links.filter(link => visibleIds.has(link.source) && visibleIds.has(link.target))
  const layout = layoutNodes(visibleNodes, selectedGroup)
  const query = options.query?.trim().toLocaleLowerCase() ?? ''
  const groups = allGroups
    .map(group => ({ ...group, items: group.items.filter(item => !query || item.label.toLocaleLowerCase().includes(query)) }))
    .filter(group => group.items.length > 0)

  return {
    stage: stage.stage,
    groups,
    selectedGroup,
    nodes: layout.nodes,
    links,
    width: 760,
    height: layout.height,
  }
}

export function createExplorerGroups(nodes: readonly GraphStageNode[]): ExplorerGroup[] {
  const buckets = new Map<ExplorerKind, Map<string, number>>([
    ['main', new Map()],
    ['subpackage', new Map()],
    ['third-party', new Map()],
  ])
  for (const node of nodes) {
    if (node.subpackage)
      increment(buckets.get('subpackage')!, node.subpackage)
    if (node.packageName)
      increment(buckets.get('third-party')!, node.packageName)
    if (!node.subpackage && !node.packageName)
      increment(buckets.get('main')!, 'main')
  }
  return (['main', 'subpackage', 'third-party'] as const).flatMap((kind) => {
    const items = [...buckets.get(kind)!]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, count]) => ({ key, label: key, count }))
    return items.length > 0 ? [{ kind, label: GROUP_LABELS[kind], items }] : []
  })
}

function collectFocusedNodeIds(stage: GraphStageReport, selectedGroup: string, selectedNodeId: string | undefined, maxNodes: number): Set<string> {
  const nodeIds = new Set(stage.nodes.map(node => node.id))
  const groupSeedNodes = stage.nodes.filter(node => matchesGroup(node, selectedGroup))
  const groupSeeds = groupSeedNodes.map(node => node.id)
  if (groupSeeds.length === 0)
    return new Set(stage.nodes.slice(0, maxNodes).map(node => node.id))

  const neighbors = new Map<string, Set<string>>()
  for (const link of stage.links) {
    if (!nodeIds.has(link.source) || !nodeIds.has(link.target))
      continue
    addNeighbor(neighbors, link.source, link.target)
    addNeighbor(neighbors, link.target, link.source)
  }
  const explicitFocus = selectedNodeId && nodeIds.has(selectedNodeId) ? selectedNodeId : undefined
  const representative = explicitFocus ?? [...groupSeedNodes]
    .sort((left, right) => {
      if (Boolean(left.isEntry) !== Boolean(right.isEntry))
        return left.isEntry ? -1 : 1
      return readableDegree(neighbors, left.id) - readableDegree(neighbors, right.id)
    })[0]
    .id
  const visible = new Set([representative])
  let frontier = [...visible]
  for (let depth = 0; depth < 3 && frontier.length > 0 && visible.size < maxNodes; depth++) {
    const next: string[] = []
    for (const nodeId of frontier) {
      for (const neighbor of neighbors.get(nodeId) ?? []) {
        if (visible.has(neighbor))
          continue
        visible.add(neighbor)
        next.push(neighbor)
        if (visible.size >= maxNodes)
          break
      }
      if (visible.size >= maxNodes)
        break
    }
    frontier = next
  }
  return visible
}

function readableDegree(neighbors: Map<string, Set<string>>, nodeId: string): number {
  const degree = neighbors.get(nodeId)?.size ?? 0
  return degree === 0 ? Number.POSITIVE_INFINITY : degree
}

function layoutNodes(nodes: readonly GraphStageNode[], selectedGroup: string) {
  const lanes: Record<ExplorerKind, GraphStageNode[]> = { 'main': [], 'subpackage': [], 'third-party': [] }
  for (const node of nodes) lanes[nodeLane(node)].push(node)
  const maxLane = Math.max(1, ...Object.values(lanes).map(items => items.length))
  const height = Math.max(420, maxLane * 82 + 72)
  const xByLane: Record<ExplorerKind, number> = { 'main': 35, 'third-party': 285, 'subpackage': 535 }
  const positioned = (['main', 'third-party', 'subpackage'] as const).flatMap(lane => lanes[lane].map((node, index) => ({
    ...node,
    label: node.label || node.id,
    lane,
    x: xByLane[lane],
    y: 52 + index * 82,
    dimmed: selectedGroup !== '' && !matchesGroup(node, selectedGroup),
  })))
  return { nodes: positioned, height }
}

function nodeLane(node: GraphStageNode): ExplorerKind {
  if (node.packageName && !node.subpackage)
    return 'third-party'
  if (node.subpackage)
    return 'subpackage'
  return 'main'
}

function matchesGroup(node: GraphStageNode, key: string): boolean {
  return key === 'main'
    ? !node.subpackage && !node.packageName
    : node.subpackage === key || node.packageName === key
}

function hasGroup(groups: readonly ExplorerGroup[], key: string): boolean {
  return groups.some(group => group.items.some(item => item.key === key))
}

function increment(bucket: Map<string, number>, key: string) {
  bucket.set(key, (bucket.get(key) ?? 0) + 1)
}

function addNeighbor(neighbors: Map<string, Set<string>>, source: string, target: string) {
  const values = neighbors.get(source) ?? new Set<string>()
  values.add(target)
  neighbors.set(source, values)
}
