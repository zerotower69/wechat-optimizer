import type { PropType } from 'vue'
import type { SemanticGraphEdge, SemanticGraphNode } from '../lib/graph-adapter'
import type { GraphCanvasTheme } from '../lib/graph-node-renderer'
import type { GraphPalettePreferences } from '../lib/graph-preferences'
import { Minus, Plus, Scan } from '@lucide/vue'
import { defineComponent, onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue'
import { shortPath } from '../lib/format'
import { createGraphNodeRenderer, defaultGraphCanvasTheme, graphNodeDisplayRadius, graphNodeGlyph, readGraphCanvasTheme } from '../lib/graph-node-renderer'

export interface NetworkPosition {
  x: number
  y: number
}

export interface NetworkLike {
  on: (event: string, handler: (params?: { nodes?: string[], node?: string }) => void) => void
  off: (event: string, handler: (params?: { nodes?: string[], node?: string }) => void) => void
  destroy: () => void
  setData: (data: { nodes: unknown[], edges: unknown[] }) => void
  getPositions: () => Record<string, NetworkPosition>
  canvasToDOM: (position: NetworkPosition) => NetworkPosition
  focus: (nodeId: string, options?: Record<string, unknown>) => void
  stabilize: (iterations?: number) => void
  setOptions: (options: Record<string, unknown>) => void
  redraw: () => void
  getScale: () => number
  getViewPosition: () => NetworkPosition
  moveTo: (options: Record<string, unknown>) => void
  moveNode: (nodeId: string, x: number, y: number) => void
  fit: (options?: Record<string, unknown>) => void
  getCanvas: () => HTMLCanvasElement | undefined
}

export interface NetworkFactory {
  create: (container: HTMLElement, options: Record<string, unknown>) => NetworkLike
}

export interface HoverPayload {
  nodeId: string
  x: number
  y: number
}

export interface PhysicsGraphExposed {
  focusNode: (nodeId: string) => void
  zoomIn: () => void
  zoomOut: () => void
  resetView: () => void
  getPositions: () => Record<string, NetworkPosition>
  getCanvas: () => HTMLCanvasElement | undefined
}

export interface GraphFlowSegment {
  start: NetworkPosition
  end: NetworkPosition
}

interface CachedVisItem {
  signature: string
  item: Record<string, unknown>
}

export const MAX_ANIMATED_GRAPH_EDGES = 72
const FLOW_SPEED_LABELS = ['', '慢', '较慢', '中', '较快', '快'] as const
const FLOW_COUNT_LABELS = ['', '少', '较少', '中', '较多', '多'] as const
const FLOW_LEVELS = [1, 2, 3, 4, 5] as const
type FlowLevel = typeof FLOW_LEVELS[number]

const GRAPH_LEGEND_ITEMS = [
  { key: 'source', label: '源码' },
  { key: 'npm', label: 'NPM' },
  { key: 'chunk', label: '分块' },
  { key: 'virtual', label: '虚拟模块' },
  { key: 'asset', label: '资源' },
  { key: 'unresolved', label: '未解析' },
] as const

export function graphFlowSegment(start: NetworkPosition, end: NetworkPosition, progress: number, trailRatio = 0.24): GraphFlowSegment {
  const head = Math.min(1, Math.max(0, progress))
  const tail = Math.max(0, head - trailRatio)
  const pointAt = (ratio: number): NetworkPosition => ({
    x: start.x + (end.x - start.x) * ratio,
    y: start.y + (end.y - start.y) * ratio,
  })
  return { start: pointAt(tail), end: pointAt(head) }
}

export function graphStructureSignature(
  nodes: readonly SemanticGraphNode[],
  edges: readonly SemanticGraphEdge[],
): string {
  const nodeIds = nodes.map(node => node.id).sort()
  const edgeIds = edges
    .map(edge => `${edge.id}:${edge.source}>${edge.target}`)
    .sort()
  return `${nodeIds.join('|')}::${edgeIds.join('|')}`
}

export function graphFlowFps(edgeCount: number): number {
  if (edgeCount > 48)
    return 20
  if (edgeCount > 24)
    return 24
  return 30
}

export function graphFlowDuration(level: number): number {
  return [4600, 4600, 3800, 3000, 2400, 1900][Math.min(5, Math.max(1, Math.round(level)))]
}

export function graphFlowLimit(level: number): number {
  return [8, 8, 16, 24, 36, 48][Math.min(5, Math.max(1, Math.round(level)))]
}

export function graphSwayTarget(nodeId: string, now: number): NetworkPosition {
  let hash = 0
  for (let index = 0; index < nodeId.length; index++)
    hash = (hash * 31 + nodeId.charCodeAt(index)) % 997
  const phase = (now / 5200) * Math.PI * 2 + (hash / 997) * Math.PI * 2
  return { x: Math.sin(phase) * 1.8, y: Math.cos(phase * 0.86) * 1.15 }
}

export function graphSwayFps(nodeCount: number): number {
  if (nodeCount > 120)
    return 10
  if (nodeCount > 60)
    return 12
  return 15
}

export function graphSpotlightNodeIds(
  edges: readonly SemanticGraphEdge[],
  pinnedNodeId: string,
  locatedNodeId = '',
): Set<string> {
  const nodeIds = new Set<string>()
  if (!pinnedNodeId)
    return nodeIds
  nodeIds.add(pinnedNodeId)
  if (locatedNodeId)
    nodeIds.add(locatedNodeId)
  for (const edge of edges) {
    if (edge.source === pinnedNodeId || edge.target === pinnedNodeId) {
      nodeIds.add(edge.source)
      nodeIds.add(edge.target)
    }
  }
  return nodeIds
}

export function limitGraphFlowEdges(
  edges: readonly SemanticGraphEdge[],
  pinnedNodeId: string,
  locatedNodeId: string,
  limit = MAX_ANIMATED_GRAPH_EDGES,
): SemanticGraphEdge[] {
  if (edges.length <= limit)
    return [...edges]

  const touches = (edge: SemanticGraphEdge, nodeId: string) => Boolean(nodeId) && (edge.source === nodeId || edge.target === nodeId)
  const locatedEdges: SemanticGraphEdge[] = []
  const pinnedEdges: SemanticGraphEdge[] = []
  const remainingEdges: SemanticGraphEdge[] = []

  for (const edge of edges) {
    if (touches(edge, locatedNodeId) && touches(edge, pinnedNodeId))
      locatedEdges.push(edge)
    else if (touches(edge, pinnedNodeId))
      pinnedEdges.push(edge)
    else
      remainingEdges.push(edge)
  }

  const selected = [...locatedEdges, ...pinnedEdges].slice(0, limit)
  const remainingSlots = limit - selected.length
  if (remainingSlots <= 0 || remainingEdges.length === 0)
    return selected

  const stride = remainingEdges.length / remainingSlots
  for (let index = 0; index < remainingSlots; index++)
    selected.push(remainingEdges[Math.floor(index * stride)])
  return selected
}

export default defineComponent({
  name: 'PhysicsGraph',
  props: {
    nodes: { type: Array as PropType<SemanticGraphNode[]>, required: true },
    edges: { type: Array as PropType<SemanticGraphEdge[]>, required: true },
    pinnedNodeId: { type: String, default: '' },
    locatedNodeId: { type: String, default: '' },
    physicsOptions: { type: Object as PropType<Record<string, unknown>>, required: true },
    palette: { type: Object as PropType<GraphPalettePreferences>, required: true },
    labelVisibility: { type: String as PropType<'selected-hover' | 'always' | 'never'>, default: 'selected-hover' },
    edgeFlowEnabled: { type: Boolean, default: true },
    edgeFlowMode: { type: String as PropType<'focus' | 'all'>, default: 'focus' },
    edgeFlowSpeed: { type: Number as PropType<1 | 2 | 3 | 4 | 5>, default: 1 },
    edgeFlowCount: { type: Number as PropType<1 | 2 | 3 | 4 | 5>, default: 1 },
    reduceMotion: { type: Boolean, default: false },
    factory: { type: Object as PropType<NetworkFactory>, required: true },
  },
  emits: {
    pin: (nodeId: string) => typeof nodeId === 'string',
    hover: (_payload: HoverPayload | undefined) => true,
    tooltip: (_payload: HoverPayload | undefined) => true,
    stabilized: () => true,
    flowControl: (payload: { speed: 1 | 2 | 3 | 4 | 5, count: 1 | 2 | 3 | 4 | 5 }) => Boolean(payload),
  },
  setup(props, { emit, expose }) {
    const rootRef = ref<HTMLElement>()
    const containerRef = ref<HTMLElement>()
    const overlayRef = ref<HTMLCanvasElement>()
    const flowSpeedLevel = ref<FlowLevel>(props.edgeFlowSpeed)
    const flowCountLevel = ref<FlowLevel>(props.edgeFlowCount)

    let network: NetworkLike | undefined
    let frame = 0
    let resizeFrame = 0
    let running = false
    let userAdjustedView = false
    let initialFitPending = true
    let lastFlowAt = 0
    let lastSwayAt = 0
    let swayReady = false
    let hoveredNodeId = ''
    let animatedEdges: SemanticGraphEdge[] = []
    let resizeObserver: ResizeObserver | undefined
    let themeObserver: MutationObserver | undefined
    let structureSignature = graphStructureSignature(props.nodes, props.edges)
    const nodeCache = new Map<string, CachedVisItem>()
    const edgeCache = new Map<string, CachedVisItem>()
    const swayBasePositions = new Map<string, NetworkPosition>()
    const swayOffsets = new Map<string, NetworkPosition>()
    const canvasTheme: GraphCanvasTheme = { ...defaultGraphCanvasTheme }

    const clickHandler = (params?: { nodes?: string[] }) => {
      const nodeId = params?.nodes?.[0]
      if (!nodeId || !network) {
        emit('tooltip', undefined)
        return
      }
      emit('pin', nodeId)
      const position = network.getPositions()[nodeId]
      if (!position)
        return
      const dom = network.canvasToDOM(position)
      emit('tooltip', { nodeId, x: dom.x, y: dom.y })
    }
    const hoverHandler = (params?: { node?: string }) => {
      if (!params?.node || !network)
        return
      hoveredNodeId = params.node
      const position = network.getPositions()[params.node]
      if (!position)
        return
      const dom = network.canvasToDOM(position)
      emit('hover', { nodeId: params.node, x: dom.x, y: dom.y })
    }
    const blurHandler = () => {
      hoveredNodeId = ''
      emit('hover', undefined)
    }
    const userViewHandler = () => {
      userAdjustedView = true
    }
    const stabilizedHandler = () => {
      network?.setOptions({ physics: { enabled: false } })
      swayReady = true
      const positions = network?.getPositions() ?? {}
      for (const [nodeId, position] of Object.entries(positions)) {
        swayBasePositions.set(nodeId, position)
        swayOffsets.set(nodeId, { x: 0, y: 0 })
      }
      if (initialFitPending && !userAdjustedView)
        network?.fit({ animation: { duration: 320, easingFunction: 'easeInOutQuad' } })
      initialFitPending = false
      emit('stabilized')
    }
    const dragEndHandler = (params?: { nodes?: string[] }) => {
      if (!network)
        return
      const positions = network.getPositions()
      for (const nodeId of params?.nodes ?? []) {
        const position = positions[nodeId]
        if (!position)
          continue
        swayBasePositions.set(nodeId, position)
        swayOffsets.set(nodeId, { x: 0, y: 0 })
      }
    }

    const zoomBy = (factor: number) => {
      if (!network)
        return
      userAdjustedView = true
      const scale = Math.min(2.5, Math.max(0.12, network.getScale() * factor))
      network.moveTo({
        position: network.getViewPosition(),
        scale,
        animation: { duration: 180, easingFunction: 'easeInOutQuad' },
      })
    }
    const resetView = () => {
      userAdjustedView = true
      network?.fit({ animation: { duration: 280, easingFunction: 'easeInOutQuad' } })
    }

    const toVisNode = (node: SemanticGraphNode, dimmed: boolean) => {
      const label = props.labelVisibility === 'always' ? shortPath(node.label, 28) : undefined
      const signature = JSON.stringify([
        node.radius,
        graphNodeGlyph(node.fileType),
        sourceColor(node.source, props.palette),
        node.source === 'unresolved',
        node.id === props.pinnedNodeId,
        node.id === props.locatedNodeId,
        dimmed,
        props.palette.pinned,
        props.palette.locatedCore,
        props.palette.locatedGlow,
        label,
        canvasTheme,
      ])
      const cached = nodeCache.get(node.id)
      if (cached?.signature === signature)
        return cached.item
      const visual = {
        radius: node.radius,
        glyph: graphNodeGlyph(node.fileType),
        color: sourceColor(node.source, props.palette),
        dashed: node.source === 'unresolved',
        pinned: node.id === props.pinnedNodeId,
        located: node.id === props.locatedNodeId,
        dimmed,
        pinnedColor: props.palette.pinned,
        locatedCore: props.palette.locatedCore,
        locatedGlow: props.palette.locatedGlow,
        label,
        theme: canvasTheme,
      }
      const item = {
        id: node.id,
        shape: 'custom',
        size: graphNodeDisplayRadius(node.radius),
        ctxRenderer: createGraphNodeRenderer(visual),
      }
      nodeCache.set(node.id, { signature, item })
      return item
    }
    const toVisEdge = (edge: SemanticGraphEdge, dimmed: boolean) => {
      const signature = JSON.stringify([edge.source, edge.target, dimmed, canvasTheme.edge, props.palette.pinned, props.palette.source])
      const cached = edgeCache.get(edge.id)
      if (cached?.signature === signature)
        return cached.item
      const item = {
        id: edge.id,
        from: edge.source,
        to: edge.target,
        color: { color: canvasTheme.edge, highlight: props.palette.pinned, hover: props.palette.source, opacity: dimmed ? 0.1 : 0.48 },
        width: dimmed ? 0.65 : 0.95,
        selectionWidth: 1.35,
        hoverWidth: 1.2,
        smooth: { enabled: false },
      }
      edgeCache.set(edge.id, { signature, item })
      return item
    }
    const syncData = () => {
      const spotlightNodeIds = graphSpotlightNodeIds(props.edges, props.pinnedNodeId, props.locatedNodeId)
      const spotlightEnabled = Boolean(props.pinnedNodeId)
      network?.setData({
        nodes: props.nodes.map(node => toVisNode(node, spotlightEnabled && !spotlightNodeIds.has(node.id))),
        edges: props.edges.map(edge => toVisEdge(edge, spotlightEnabled && edge.source !== props.pinnedNodeId && edge.target !== props.pinnedNodeId)),
      })
      const nodeIds = new Set(props.nodes.map(node => node.id))
      const edgeIds = new Set(props.edges.map(edge => edge.id))
      for (const nodeId of nodeCache.keys()) {
        if (!nodeIds.has(nodeId))
          nodeCache.delete(nodeId)
      }
      for (const nodeId of swayBasePositions.keys()) {
        if (!nodeIds.has(nodeId)) {
          swayBasePositions.delete(nodeId)
          swayOffsets.delete(nodeId)
        }
      }
      for (const edgeId of edgeCache.keys()) {
        if (!edgeIds.has(edgeId))
          edgeCache.delete(edgeId)
      }
    }

    const ensureOverlaySize = () => {
      const overlay = overlayRef.value
      const root = rootRef.value
      if (!overlay || !root)
        return
      if (overlay.width !== root.clientWidth || overlay.height !== root.clientHeight) {
        overlay.width = root.clientWidth
        overlay.height = root.clientHeight
      }
    }
    const clearOverlay = () => {
      const overlay = overlayRef.value
      const context = overlay?.getContext('2d')
      if (!overlay || !context)
        return
      context.clearRect(0, 0, overlay.width, overlay.height)
    }

    const touches = (edge: SemanticGraphEdge, nodeId: string) => edge.source === nodeId || edge.target === nodeId
    const isLocatedEdge = (edge: SemanticGraphEdge) =>
      Boolean(props.locatedNodeId && props.pinnedNodeId && touches(edge, props.locatedNodeId) && touches(edge, props.pinnedNodeId))
    const isAnimatedEdge = (edge: SemanticGraphEdge): boolean => {
      if (isLocatedEdge(edge))
        return true
      if (!props.edgeFlowEnabled || props.reduceMotion)
        return false
      if (props.edgeFlowMode === 'all')
        return true
      return Boolean(props.pinnedNodeId) && touches(edge, props.pinnedNodeId)
    }
    const refreshAnimatedEdges = () => {
      animatedEdges = limitGraphFlowEdges(
        props.edges.filter(isAnimatedEdge),
        props.pinnedNodeId,
        props.locatedNodeId,
        graphFlowLimit(flowCountLevel.value),
      )
    }
    const flowColor = (edge: SemanticGraphEdge): string => {
      if (isLocatedEdge(edge))
        return props.palette.locatedCore
      if (edge.target === props.pinnedNodeId)
        return '#5AA7FF'
      return props.palette.pinned
    }
    const hash01 = (value: string): number => {
      let hash = 0
      for (let index = 0; index < value.length; index++)
        hash = (hash * 31 + value.charCodeAt(index)) % 997
      return hash / 997
    }

    const drawLocatedPulse = (context: CanvasRenderingContext2D, positions: Record<string, NetworkPosition>, now: number) => {
      if (!props.locatedNodeId || !network)
        return
      const position = positions[props.locatedNodeId]
      if (!position)
        return
      const center = network.canvasToDOM(position)
      const phase = (now % 1600) / 1600
      context.beginPath()
      context.arc(center.x, center.y, 14 + phase * 12, 0, Math.PI * 2)
      context.strokeStyle = props.palette.locatedGlow
      context.globalAlpha = Math.max(0.15, 0.9 - phase * 0.7)
      context.lineWidth = 2
      context.stroke()
      context.globalAlpha = 1
    }

    const drawFlow = (now: number) => {
      const overlay = overlayRef.value
      const context = overlay?.getContext('2d')
      if (!overlay || !context || !network)
        return
      ensureOverlaySize()
      context.clearRect(0, 0, overlay.width, overlay.height)
      const positions = network.getPositions()
      for (const edge of animatedEdges) {
        const from = positions[edge.source]
        const to = positions[edge.target]
        if (!from || !to)
          continue
        const start = network.canvasToDOM(from)
        const end = network.canvasToDOM(to)
        const progress = ((now / graphFlowDuration(flowSpeedLevel.value)) + hash01(edge.id)) % 1
        const segment = graphFlowSegment(start, end, progress)
        const color = flowColor(edge)
        context.save()
        context.beginPath()
        context.moveTo(segment.start.x, segment.start.y)
        context.lineTo(segment.end.x, segment.end.y)
        context.lineCap = 'round'
        context.lineWidth = 1.55
        context.strokeStyle = colorWithAlpha(color, 0.28)
        context.shadowColor = color
        context.shadowBlur = 3
        context.stroke()
        const core = graphFlowSegment(start, end, progress, 0.1)
        context.beginPath()
        context.moveTo(core.start.x, core.start.y)
        context.lineTo(core.end.x, core.end.y)
        context.lineWidth = 0.78
        context.strokeStyle = colorWithAlpha(color, 0.92)
        context.shadowBlur = 1.5
        context.stroke()
        context.restore()
      }
      drawLocatedPulse(context, positions, now)
    }
    const animateSway = (now: number) => {
      if (!network || !swayReady || props.reduceMotion || now - lastSwayAt < 1000 / graphSwayFps(props.nodes.length))
        return
      lastSwayAt = now
      const positions = network.getPositions()
      for (const node of props.nodes) {
        const currentPosition = positions[node.id]
        if (!currentPosition)
          continue
        if (!swayBasePositions.has(node.id)) {
          swayBasePositions.set(node.id, currentPosition)
          swayOffsets.set(node.id, { x: 0, y: 0 })
        }
        if (node.id === hoveredNodeId)
          continue
        const base = swayBasePositions.get(node.id) as NetworkPosition
        const previous = swayOffsets.get(node.id) ?? { x: 0, y: 0 }
        const target = graphSwayTarget(node.id, now)
        const next = {
          x: previous.x + (target.x - previous.x) * 0.22,
          y: previous.y + (target.y - previous.y) * 0.22,
        }
        swayOffsets.set(node.id, next)
        network.moveNode(node.id, base.x + next.x, base.y + next.y)
      }
    }
    const tick = (now: number) => {
      if (!running)
        return
      animateSway(now)
      if ((props.edgeFlowEnabled || props.locatedNodeId) && now - lastFlowAt >= 1000 / graphFlowFps(animatedEdges.length)) {
        lastFlowAt = now
        drawFlow(now)
      }
      frame = requestAnimationFrame(tick)
    }
    const startLoop = () => {
      refreshAnimatedEdges()
      if (running || props.reduceMotion)
        return
      running = true
      lastFlowAt = 0
      lastSwayAt = 0
      frame = requestAnimationFrame(tick)
    }
    const stopLoop = () => {
      running = false
      if (frame)
        cancelAnimationFrame(frame)
      frame = 0
      clearOverlay()
    }
    const onVisibilityChange = () => {
      if (document.hidden)
        stopLoop()
      else
        startLoop()
    }

    onMounted(() => {
      if (!containerRef.value)
        return
      Object.assign(canvasTheme, readGraphCanvasTheme(rootRef.value ?? containerRef.value))
      network = props.factory.create(containerRef.value, {
        physics: toRaw(props.physicsOptions),
        interaction: { hover: true, multiselect: false },
        nodes: { chosen: false },
        edges: { chosen: false },
      })
      network.on('click', clickHandler)
      network.on('hoverNode', hoverHandler)
      network.on('blurNode', blurHandler)
      network.on('dragStart', userViewHandler)
      network.on('dragEnd', dragEndHandler)
      network.on('zoom', userViewHandler)
      network.on('stabilized', stabilizedHandler)
      syncData()
      if (props.locatedNodeId)
        network.focus(props.locatedNodeId)
      refreshAnimatedEdges()
      if (typeof ResizeObserver !== 'undefined' && rootRef.value) {
        resizeObserver = new ResizeObserver(() => {
          if (resizeFrame)
            return
          resizeFrame = requestAnimationFrame(() => {
            resizeFrame = 0
            ensureOverlaySize()
            network?.redraw()
          })
        })
        resizeObserver.observe(rootRef.value)
      }
      if (typeof MutationObserver !== 'undefined') {
        themeObserver = new MutationObserver(() => {
          if (!rootRef.value)
            return
          Object.assign(canvasTheme, readGraphCanvasTheme(rootRef.value))
          syncData()
          network?.redraw()
          drawFlow(Date.now())
        })
        themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
      }
      document.addEventListener('visibilitychange', onVisibilityChange)
      startLoop()
    })

    watch(() => [props.nodes, props.edges] as const, () => {
      const nextStructureSignature = graphStructureSignature(props.nodes, props.edges)
      const structureChanged = nextStructureSignature !== structureSignature
      syncData()
      refreshAnimatedEdges()
      if (structureChanged) {
        swayReady = false
        structureSignature = nextStructureSignature
        network?.setOptions({ physics: { enabled: true } })
        network?.stabilize()
      }
    })
    watch(() => [props.pinnedNodeId, props.locatedNodeId, props.labelVisibility, props.palette] as const, (next, previous) => {
      syncData()
      if (next[1] && next[1] !== previous?.[1])
        network?.focus(next[1])
      stopLoop()
      startLoop()
      if (!props.edgeFlowEnabled || props.reduceMotion)
        drawFlow(Date.now())
    })
    watch(() => [props.edgeFlowSpeed, props.edgeFlowCount] as const, ([speed, count]) => {
      flowSpeedLevel.value = speed
      flowCountLevel.value = count
    })
    watch(() => [flowSpeedLevel.value, flowCountLevel.value] as const, () => {
      stopLoop()
      startLoop()
    })
    watch(() => [props.edgeFlowEnabled, props.edgeFlowMode, props.reduceMotion] as const, () => {
      stopLoop()
      startLoop()
    })

    const setFlowSpeed = (level: FlowLevel) => {
      flowSpeedLevel.value = level
      emit('flowControl', { speed: level, count: flowCountLevel.value })
    }
    const setFlowCount = (level: FlowLevel) => {
      flowCountLevel.value = level
      emit('flowControl', { speed: flowSpeedLevel.value, count: level })
    }

    onBeforeUnmount(() => {
      stopLoop()
      resizeObserver?.disconnect()
      resizeObserver = undefined
      if (resizeFrame)
        cancelAnimationFrame(resizeFrame)
      resizeFrame = 0
      themeObserver?.disconnect()
      themeObserver = undefined
      document.removeEventListener('visibilitychange', onVisibilityChange)
      if (network) {
        network.off('click', clickHandler)
        network.off('hoverNode', hoverHandler)
        network.off('blurNode', blurHandler)
        network.off('dragStart', userViewHandler)
        network.off('dragEnd', dragEndHandler)
        network.off('zoom', userViewHandler)
        network.off('stabilized', stabilizedHandler)
        network.destroy()
        network = undefined
      }
    })

    expose({
      focusNode(nodeId: string) {
        network?.focus(nodeId)
      },
      zoomIn() {
        zoomBy(1.22)
      },
      zoomOut() {
        zoomBy(1 / 1.22)
      },
      resetView,
      getPositions(): Record<string, NetworkPosition> {
        return network?.getPositions() ?? {}
      },
      getCanvas(): HTMLCanvasElement | undefined {
        return network?.getCanvas()
      },
    })

    return () => (
      <div class="physics-graph" ref={rootRef}>
        <div class="physics-graph-canvas" ref={containerRef} />
        <canvas class="physics-graph-overlay" ref={overlayRef} />
        <div class="physics-graph-control-stack">
          <div class="physics-graph-controls" role="group" aria-label="Graph 缩放控制">
            <button type="button" title="放大" aria-label="放大 Graph" onClick={() => zoomBy(1.22)}><Plus size={14} aria-hidden="true" /></button>
            <button type="button" title="缩小" aria-label="缩小 Graph" onClick={() => zoomBy(1 / 1.22)}><Minus size={14} aria-hidden="true" /></button>
            <button type="button" title="重置视图" aria-label="重置 Graph 视图" onClick={resetView}><Scan size={14} aria-hidden="true" /></button>
          </div>
          <div class="physics-graph-flow-controls" aria-label="流光控制">
            <div class="physics-graph-flow-field">
              <span>
                速度
                <b>{FLOW_SPEED_LABELS[flowSpeedLevel.value]}</b>
              </span>
              <div class="physics-graph-flow-meter" role="radiogroup" aria-label="流光速度档位">
                {FLOW_LEVELS.map(level => (
                  <button
                    key={level}
                    type="button"
                    role="radio"
                    aria-checked={flowSpeedLevel.value === level}
                    class={{ active: level <= flowSpeedLevel.value, current: level === flowSpeedLevel.value }}
                    title={`速度：${FLOW_SPEED_LABELS[level]}`}
                    onClick={() => setFlowSpeed(level)}
                  >
                    <i />
                  </button>
                ))}
              </div>
              <small>
                <i>慢</i>
                <i>快</i>
              </small>
            </div>
            <div class="physics-graph-flow-field">
              <span>
                数量
                <b>{FLOW_COUNT_LABELS[flowCountLevel.value]}</b>
              </span>
              <div class="physics-graph-flow-meter" role="radiogroup" aria-label="同时流光数量档位">
                {FLOW_LEVELS.map(level => (
                  <button
                    key={level}
                    type="button"
                    role="radio"
                    aria-checked={flowCountLevel.value === level}
                    class={{ active: level <= flowCountLevel.value, current: level === flowCountLevel.value }}
                    title={`数量：${FLOW_COUNT_LABELS[level]}`}
                    onClick={() => setFlowCount(level)}
                  >
                    <i />
                  </button>
                ))}
              </div>
              <small>
                <i>少</i>
                <i>多</i>
              </small>
            </div>
          </div>
        </div>
        <aside class="physics-graph-legend" aria-label="知识图谱图例">
          <strong>图例</strong>
          <div class="physics-graph-legend-items">
            {GRAPH_LEGEND_ITEMS.map(item => (
              <span class="physics-graph-legend-item" key={item.key}>
                <i
                  class={{ 'is-unresolved': item.key === 'unresolved' }}
                  style={{ borderColor: props.palette[item.key], backgroundColor: item.key === 'unresolved' ? 'transparent' : props.palette[item.key] }}
                />
                {item.label}
              </span>
            ))}
            <span class="physics-graph-legend-item">
              <i class="is-flow" />
              依赖流向
            </span>
          </div>
        </aside>
      </div>
    )
  },
})

function sourceColor(source: SemanticGraphNode['source'], palette: GraphPalettePreferences): string {
  switch (source) {
    case 'npm':
      return palette.npm
    case 'chunk':
      return palette.chunk
    case 'virtual':
      return palette.virtual
    case 'asset':
      return palette.asset
    case 'unresolved':
      return palette.unresolved
    default:
      return palette.source
  }
}

function colorWithAlpha(color: string, alpha: number): string {
  const normalized = color.trim()
  const match = normalized.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i)
  if (!match)
    return normalized
  const [, red, green, blue] = match
  return `rgba(${Number.parseInt(red, 16)}, ${Number.parseInt(green, 16)}, ${Number.parseInt(blue, 16)}, ${alpha})`
}
