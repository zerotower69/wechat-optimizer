import Graph from 'graphology'
import Sigma from 'sigma'

export interface SigmaGraphNode {
  id: string
  label?: string
  layer?: string
  scope?: string
  color?: string
  size?: number
  x?: number
  y?: number
  [key: string]: unknown
}

export interface SigmaGraphEdge {
  id?: string
  source: string
  target: string
  kind?: string
  color?: string
  size?: number
  [key: string]: unknown
}

export interface SigmaGraphDescriptor {
  nodes: readonly SigmaGraphNode[]
  edges: readonly SigmaGraphEdge[]
}

export interface SigmaGraphOptions {
  nodeColor?: string
  nodeSize?: number
  edgeColor?: string
  edgeSize?: number
  onNodeClick?: (node: SigmaGraphNode) => void
  onNodeHover?: (node: SigmaGraphNode | undefined) => void
}

export interface SigmaGraphController {
  graph: Graph
  renderer: Sigma
  update: (descriptor: SigmaGraphDescriptor) => void
  select: (nodeId?: string) => void
  focus: (nodeId: string) => void
  clearSelection: () => void
  destroy: () => void
}

const DEFAULTS = {
  nodeColor: '#2563eb',
  nodeSize: 8,
  edgeColor: '#cbd5e1',
  edgeSize: 1,
}

export function createSigmaGraph(
  container: HTMLElement,
  descriptor: SigmaGraphDescriptor,
  options: SigmaGraphOptions = {},
): SigmaGraphController {
  const settings = { ...DEFAULTS, ...options }
  const graph = new Graph({ multi: false, type: 'directed' })
  let selectedNode: string | undefined

  const renderer = new Sigma(graph, container, {
    renderLabels: true,
    defaultNodeColor: settings.nodeColor,
    defaultEdgeColor: settings.edgeColor,
    nodeReducer: (node, attributes) => {
      if (!selectedNode)
        return attributes
      const selected = node === selectedNode || graph.neighbors(selectedNode).includes(node)
      return selected ? attributes : { ...attributes, color: '#e2e8f0', label: '' }
    },
    edgeReducer: (edge, attributes) => {
      if (!selectedNode)
        return attributes
      const extremities = graph.extremities(edge)
      return extremities.includes(selectedNode) ? { ...attributes, color: '#2563eb', size: 2 } : { ...attributes, color: '#f1f5f9' }
    },
  })

  const update = (next: SigmaGraphDescriptor) => {
    graph.clear()
    for (const [index, node] of next.nodes.entries()) {
      graph.addNode(node.id, {
        ...node,
        x: node.x ?? Math.cos(index) * (1 + index / Math.max(next.nodes.length, 1)),
        y: node.y ?? Math.sin(index) * (1 + index / Math.max(next.nodes.length, 1)),
        size: node.size ?? settings.nodeSize,
        color: node.color ?? settings.nodeColor,
        label: node.label ?? node.id,
      })
    }
    for (const [index, edge] of next.edges.entries()) {
      if (!graph.hasNode(edge.source) || !graph.hasNode(edge.target) || graph.hasEdge(edge.source, edge.target))
        continue
      graph.addEdge(edge.source, edge.target, {
        ...edge,
        key: edge.id ?? `edge-${index}`,
        size: edge.size ?? settings.edgeSize,
        color: edge.color ?? settings.edgeColor,
      })
    }
    renderer.refresh()
  }

  const select = (nodeId?: string) => {
    selectedNode = nodeId && graph.hasNode(nodeId) ? nodeId : undefined
    renderer.refresh()
    options.onNodeHover?.(selectedNode ? graph.getNodeAttributes(selectedNode) as SigmaGraphNode : undefined)
  }

  renderer.on('clickNode', ({ node }) => {
    select(node)
    options.onNodeClick?.(graph.getNodeAttributes(node) as SigmaGraphNode)
  })
  renderer.on('enterNode', ({ node }) => options.onNodeHover?.(graph.getNodeAttributes(node) as SigmaGraphNode))
  renderer.on('leaveNode', () => options.onNodeHover?.(undefined))

  update(descriptor)
  return {
    graph,
    renderer,
    update,
    select,
    focus: (nodeId) => {
      if (!graph.hasNode(nodeId))
        return
      renderer.getCamera().animate(renderer.getNodeDisplayData(nodeId) ?? { x: 0.5, y: 0.5, ratio: 0.5 })
      select(nodeId)
    },
    clearSelection: () => select(),
    destroy: () => renderer.kill(),
  }
}
