import type { PropType } from 'vue'
import type { SemanticGraphEdge, SemanticGraphNode } from '../lib/graph-adapter'
import type { GraphPalettePreferences } from '../lib/graph-preferences'
import { defineComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { shortPath } from '../lib/format'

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

const FILE_TYPE_GLYPH: Record<string, string> = {
  vue: 'V',
  ts: 'TS',
  js: 'JS',
  json: '{}',
  css: '#',
  wxml: '<>',
  wxss: '#',
  image: 'IMG',
  font: 'F',
  other: '·',
}

export interface PhysicsGraphExposed {
  focusNode: (nodeId: string) => void
  getPositions: () => Record<string, NetworkPosition>
  getCanvas: () => HTMLCanvasElement | undefined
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
    reduceMotion: { type: Boolean, default: false },
    factory: { type: Object as PropType<NetworkFactory>, required: true },
  },
  emits: {
    pin: (nodeId: string) => typeof nodeId === 'string',
    hover: (_payload: HoverPayload | undefined) => true,
    stabilized: () => true,
  },
  setup(props, { emit, expose }) {
    const rootRef = ref<HTMLElement>()
    const containerRef = ref<HTMLElement>()
    const overlayRef = ref<HTMLCanvasElement>()

    let network: NetworkLike | undefined
    let frame = 0
    let running = false

    const clickHandler = (params?: { nodes?: string[] }) => {
      const nodeId = params?.nodes?.[0]
      if (nodeId)
        emit('pin', nodeId)
    }
    const hoverHandler = (params?: { node?: string }) => {
      if (!params?.node || !network)
        return
      const position = network.getPositions()[params.node]
      if (!position)
        return
      const dom = network.canvasToDOM(position)
      emit('hover', { nodeId: params.node, x: dom.x, y: dom.y })
    }
    const blurHandler = () => emit('hover', undefined)
    const stabilizedHandler = () => emit('stabilized')

    const toVisNode = (node: SemanticGraphNode) => ({
      id: node.id,
      label: props.labelVisibility === 'always' ? shortPath(node.label, 28) : '',
      radius: node.radius,
      glyph: FILE_TYPE_GLYPH[node.fileType] ?? '·',
      color: sourceColor(node.source, props.palette),
      dashed: node.source === 'unresolved',
      pinned: node.id === props.pinnedNodeId,
      located: node.id === props.locatedNodeId,
      pinnedColor: props.palette.pinned,
      locatedCore: props.palette.locatedCore,
      locatedGlow: props.palette.locatedGlow,
    })
    const toVisEdge = (edge: SemanticGraphEdge) => ({ id: edge.id, from: edge.source, to: edge.target, arrows: 'to' })
    const syncData = () => {
      network?.setData({ nodes: props.nodes.map(toVisNode), edges: props.edges.map(toVisEdge) })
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
      for (const edge of props.edges) {
        if (!isAnimatedEdge(edge))
          continue
        const from = positions[edge.source]
        const to = positions[edge.target]
        if (!from || !to)
          continue
        const start = network.canvasToDOM(from)
        const end = network.canvasToDOM(to)
        const progress = ((now / 1400) + hash01(edge.id)) % 1
        context.beginPath()
        context.arc(start.x + (end.x - start.x) * progress, start.y + (end.y - start.y) * progress, 2.4, 0, Math.PI * 2)
        context.fillStyle = flowColor(edge)
        context.fill()
      }
      drawLocatedPulse(context, positions, now)
    }
    const tick = () => {
      if (!running)
        return
      drawFlow(Date.now())
      frame = requestAnimationFrame(tick)
    }
    const startLoop = () => {
      if (running || !props.edgeFlowEnabled || props.reduceMotion)
        return
      running = true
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
      network = props.factory.create(containerRef.value, props.physicsOptions)
      network.on('click', clickHandler)
      network.on('hoverNode', hoverHandler)
      network.on('blurNode', blurHandler)
      network.on('stabilized', stabilizedHandler)
      syncData()
      document.addEventListener('visibilitychange', onVisibilityChange)
      startLoop()
    })

    watch(() => [props.nodes, props.edges] as const, () => {
      syncData()
      network?.stabilize()
    })
    watch(() => [props.pinnedNodeId, props.locatedNodeId, props.labelVisibility, props.palette] as const, () => {
      syncData()
      if (!props.edgeFlowEnabled || props.reduceMotion)
        drawFlow(Date.now())
    })
    watch(() => [props.edgeFlowEnabled, props.edgeFlowMode, props.reduceMotion] as const, () => {
      stopLoop()
      startLoop()
    })

    onBeforeUnmount(() => {
      stopLoop()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      if (network) {
        network.off('click', clickHandler)
        network.off('hoverNode', hoverHandler)
        network.off('blurNode', blurHandler)
        network.off('stabilized', stabilizedHandler)
        network.destroy()
        network = undefined
      }
    })

    expose({
      focusNode(nodeId: string) {
        network?.focus(nodeId)
      },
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
