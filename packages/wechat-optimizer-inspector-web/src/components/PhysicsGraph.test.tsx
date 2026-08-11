// @vitest-environment happy-dom
import type { SemanticGraphEdge, SemanticGraphNode } from '../lib/graph-adapter'
import type { NetworkFactory, NetworkLike, NetworkPosition } from './PhysicsGraph'
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { defaultGraphPreferences } from '../lib/graph-preferences'
import PhysicsGraph, {
  graphFlowDuration,
  graphFlowFps,
  graphFlowLimit,
  graphFlowSegment,
  graphSpotlightNodeIds,
  graphStructureSignature,
  graphSwayFps,
  graphSwayTarget,
  limitGraphFlowEdges,
} from './PhysicsGraph'

interface FakeNetwork extends NetworkLike {
  destroyed: boolean
  lastData: { nodes: unknown[], edges: unknown[] }
  focused: string[]
  stabilizedCalls: number
  optionUpdates: Record<string, unknown>[]
  redrawCalls: number
  scale: number
  fitCalls: number
  moveCalls: Record<string, unknown>[]
  nodeMoveCalls: Array<{ nodeId: string, x: number, y: number }>
  trigger: (event: string, params?: { nodes?: string[], node?: string }) => void
}

function createFakeFactory() {
  const created: FakeNetwork[] = []
  const options: Record<string, unknown>[] = []
  const factory: NetworkFactory = {
    create(_container, networkOptions) {
      options.push(networkOptions)
      const handlers = new Map<string, (params?: { nodes?: string[], node?: string }) => void>()
      const network: FakeNetwork = {
        destroyed: false,
        lastData: { nodes: [], edges: [] },
        focused: [],
        stabilizedCalls: 0,
        optionUpdates: [],
        redrawCalls: 0,
        scale: 1,
        fitCalls: 0,
        moveCalls: [],
        nodeMoveCalls: [],
        on: vi.fn((event, handler) => { handlers.set(event, handler) }),
        off: vi.fn((event) => { handlers.delete(event) }),
        destroy: vi.fn(() => { network.destroyed = true }),
        setData: vi.fn((data) => { network.lastData = data as { nodes: unknown[], edges: unknown[] } }),
        getPositions: vi.fn(() => ({ a: { x: 0, y: 0 }, b: { x: 10, y: 10 } } as Record<string, NetworkPosition>)),
        canvasToDOM: vi.fn(position => ({ x: position.x + 1, y: position.y + 1 })),
        focus: vi.fn(nodeId => network.focused.push(nodeId)),
        stabilize: vi.fn(() => { network.stabilizedCalls += 1 }),
        setOptions: vi.fn(options => network.optionUpdates.push(options)),
        redraw: vi.fn(() => { network.redrawCalls += 1 }),
        getScale: vi.fn(() => network.scale),
        getViewPosition: vi.fn(() => ({ x: 4, y: 6 })),
        moveTo: vi.fn((moveOptions) => { network.moveCalls.push(moveOptions) }),
        moveNode: vi.fn((nodeId, x, y) => { network.nodeMoveCalls.push({ nodeId, x, y }) }),
        fit: vi.fn(() => { network.fitCalls += 1 }),
        getCanvas: vi.fn(() => undefined),
        trigger: (event, params) => handlers.get(event)?.(params),
      }
      created.push(network)
      return network
    },
  }
  return { factory, created, options }
}

function makeNode(id: string): SemanticGraphNode {
  return {
    id,
    path: id,
    label: id,
    source: 'source',
    fileType: 'vue',
    isEntry: id === 'a',
    sourceTags: ['SOURCE'],
    statusTags: [],
    inDegree: 1,
    outDegree: 1,
    radius: 15,
  }
}

function makeEdge(source: string, target: string): SemanticGraphEdge {
  return { id: `${source}->${target}`, source, target }
}

function baseProps() {
  return {
    nodes: [makeNode('a'), makeNode('b')],
    edges: [makeEdge('a', 'b')],
    pinnedNodeId: '',
    locatedNodeId: '',
    physicsOptions: {},
    palette: defaultGraphPreferences().palette,
    labelVisibility: 'selected-hover' as const,
    edgeFlowEnabled: false,
    edgeFlowMode: 'focus' as const,
    reduceMotion: false,
  }
}

describe('physicsGraph', () => {
  it('keeps graph sway subtle and lowers its frame rate for dense graphs', () => {
    const target = graphSwayTarget('src/app.ts', 1200)
    expect(Math.abs(target.x)).toBeLessThanOrEqual(1.8)
    expect(Math.abs(target.y)).toBeLessThanOrEqual(1.15)
    expect(graphSwayFps(40)).toBe(15)
    expect(graphSwayFps(80)).toBe(12)
    expect(graphSwayFps(160)).toBe(10)
  })

  it('keeps the pinned node, its one-hop neighbors and the located node in the spotlight', () => {
    expect([...graphSpotlightNodeIds([
      makeEdge('a', 'b'),
      makeEdge('c', 'a'),
      makeEdge('c', 'd'),
    ], 'a', 'd')]).toEqual(['a', 'd', 'b', 'c'])
    expect(graphSpotlightNodeIds([makeEdge('a', 'b')], '')).toEqual(new Set())
  })

  it('calculates a directional light trail segment', () => {
    const segment = graphFlowSegment({ x: 0, y: 0 }, { x: 100, y: 40 }, 0.6)
    expect(segment.start.x).toBeCloseTo(36)
    expect(segment.start.y).toBeCloseTo(14.4)
    expect(segment.end).toEqual({ x: 60, y: 24 })
  })

  it('creates the same structure signature for reordered graph data', () => {
    expect(graphStructureSignature(
      [makeNode('a'), makeNode('b')],
      [makeEdge('a', 'b')],
    )).toBe(graphStructureSignature(
      [makeNode('b'), makeNode('a')],
      [makeEdge('a', 'b')],
    ))
  })

  it('limits animated edges while prioritizing the located and pinned neighborhood', () => {
    const edges = [
      makeEdge('located', 'pinned'),
      makeEdge('pinned', 'nearby'),
      ...Array.from({ length: 10 }, (_, index) => makeEdge(`source-${index}`, `target-${index}`)),
    ]
    const limited = limitGraphFlowEdges(edges, 'pinned', 'located', 4)
    expect(limited).toHaveLength(4)
    expect(limited.slice(0, 2).map(edge => edge.id)).toEqual([
      'located->pinned',
      'pinned->nearby',
    ])
  })

  it('reduces flow frame rate as animated edge count grows', () => {
    expect(graphFlowFps(12)).toBe(30)
    expect(graphFlowFps(36)).toBe(24)
    expect(graphFlowFps(60)).toBe(20)
  })

  it('maps flow control levels to slower durations and bounded edge counts', () => {
    expect([1, 2, 3, 4, 5].map(graphFlowDuration)).toEqual([4600, 3800, 3000, 2400, 1900])
    expect([1, 2, 3, 4, 5].map(graphFlowLimit)).toEqual([8, 16, 24, 36, 48])
  })

  it('renders the unified graph legend', () => {
    const { factory } = createFakeFactory()
    const wrapper = mount(PhysicsGraph, { props: { ...baseProps(), factory } })
    expect(wrapper.find('.physics-graph-legend').attributes('aria-label')).toBe('知识图谱图例')
    expect(wrapper.findAll('.physics-graph-legend-item')).toHaveLength(7)
    expect(wrapper.text()).toContain('源码')
    expect(wrapper.text()).toContain('依赖流向')
  })

  it('creates the network and syncs mapped data', () => {
    const { factory, created } = createFakeFactory()
    mount(PhysicsGraph, { props: { ...baseProps(), factory } })
    expect(created).toHaveLength(1)
    const data = created[0].lastData
    expect(data.nodes).toHaveLength(2)
    expect(data.edges).toHaveLength(1)
    expect((data.edges[0] as { from: string, to: string }).from).toBe('a')
  })

  it('passes solver settings under the vis-network physics option', () => {
    const { factory, options } = createFakeFactory()
    const physicsOptions = { solver: 'forceAtlas2Based', maxVelocity: 146 }
    mount(PhysicsGraph, { props: { ...baseProps(), physicsOptions, factory } })
    expect(options[0]).toMatchObject({
      physics: physicsOptions,
      interaction: { hover: true },
      nodes: { chosen: false },
      edges: { chosen: false },
    })
  })

  it('maps every graph node to the reference custom circle renderer', () => {
    const { factory, created } = createFakeFactory()
    mount(PhysicsGraph, { props: { ...baseProps(), factory } })
    const node = created[0].lastData.nodes[0] as { shape: string, size: number, ctxRenderer: unknown }
    expect(node).toMatchObject({ shape: 'custom', size: 15 })
    expect(node.ctxRenderer).toBeTypeOf('function')
  })

  it('pins a clicked node and emits a persistent tooltip position', async () => {
    const { factory, created } = createFakeFactory()
    const wrapper = mount(PhysicsGraph, { props: { ...baseProps(), factory } })
    created[0].trigger('click', { nodes: ['b'] })
    expect(wrapper.emitted('pin')?.[0]).toEqual(['b'])
    expect(wrapper.emitted('tooltip')?.[0]).toEqual([{ nodeId: 'b', x: 11, y: 11 }])
    created[0].trigger('click', { nodes: [] })
    expect(wrapper.emitted('tooltip')?.[1]).toEqual([undefined])
  })

  it('emits hover with DOM coordinates and clears on blur', async () => {
    const { factory, created } = createFakeFactory()
    const wrapper = mount(PhysicsGraph, { props: { ...baseProps(), factory } })
    created[0].trigger('hoverNode', { node: 'a' })
    expect(wrapper.emitted('hover')?.[0]).toEqual([{ nodeId: 'a', x: 1, y: 1 }])
    created[0].trigger('blurNode')
    expect(wrapper.emitted('hover')?.[1]).toEqual([undefined])
  })

  it('re-syncs and re-stabilizes when visible nodes change', async () => {
    const { factory, created } = createFakeFactory()
    const props = baseProps()
    const wrapper = mount(PhysicsGraph, { props: { ...props, factory } })
    created[0].stabilizedCalls = 0
    await wrapper.setProps({ nodes: [makeNode('a')] })
    expect(created[0].lastData.nodes).toHaveLength(1)
    expect(created[0].stabilizedCalls).toBe(1)
  })

  it('keeps cached vis objects and skips stabilization for visual-only updates', async () => {
    const { factory, created } = createFakeFactory()
    const props = baseProps()
    const wrapper = mount(PhysicsGraph, { props: { ...props, factory } })
    const previousNode = created[0].lastData.nodes[0]
    const previousEdge = created[0].lastData.edges[0]
    created[0].stabilizedCalls = 0

    await wrapper.setProps({
      nodes: props.nodes.map(node => ({ ...node })),
      edges: props.edges.map(edge => ({ ...edge })),
    })

    expect(created[0].lastData.nodes[0]).toBe(previousNode)
    expect(created[0].lastData.edges[0]).toBe(previousEdge)
    expect(created[0].stabilizedCalls).toBe(0)
  })

  it('uses straight graph edges so the light trail follows the rendered line', () => {
    const { factory, created } = createFakeFactory()
    mount(PhysicsGraph, { props: { ...baseProps(), factory } })
    expect(created[0].lastData.edges[0]).toMatchObject({
      smooth: { enabled: false },
    })
  })

  it('destroys the network and unbinds events on unmount', () => {
    const { factory, created } = createFakeFactory()
    const wrapper = mount(PhysicsGraph, { props: { ...baseProps(), factory } })
    wrapper.unmount()
    expect(created[0].destroyed).toBe(true)
    expect(created[0].off).toHaveBeenCalled()
  })

  it('stops physics after stabilization and re-enables it for structural updates', async () => {
    const { factory, created } = createFakeFactory()
    const wrapper = mount(PhysicsGraph, { props: { ...baseProps(), factory } })
    created[0].trigger('stabilized')
    expect(created[0].optionUpdates.at(-1)).toEqual({ physics: { enabled: false } })

    await wrapper.setProps({ nodes: [makeNode('a')] })
    expect(created[0].optionUpdates).toContainEqual({ physics: { enabled: true } })
  })

  it('starts subtle graph sway even before a focus-mode node is selected', () => {
    const raf = vi.fn(() => 1)
    vi.stubGlobal('requestAnimationFrame', raf)
    try {
      const { factory } = createFakeFactory()
      mount(PhysicsGraph, { props: { ...baseProps(), edgeFlowEnabled: true, edgeFlowMode: 'focus', factory } })
      expect(raf).toHaveBeenCalledTimes(1)
    }
    finally {
      vi.unstubAllGlobals()
    }
  })

  it('redraws the network when its container is resized', () => {
    let resize: (() => void) | undefined
    let resizeFrame: FrameRequestCallback | undefined
    const observe = vi.fn()
    const disconnect = vi.fn()
    const raf = vi.fn((callback: FrameRequestCallback) => {
      resizeFrame = callback
      return 1
    })
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resize = callback }
      observe = observe
      disconnect = disconnect
    })
    vi.stubGlobal('requestAnimationFrame', raf)
    try {
      const { factory, created } = createFakeFactory()
      mount(PhysicsGraph, { props: { ...baseProps(), factory } })
      resize?.()
      resize?.()
      expect(observe).toHaveBeenCalled()
      expect(raf).toHaveBeenCalledTimes(2)
      expect(created[0].redrawCalls).toBe(0)
      resizeFrame?.(0)
      expect(created[0].redrawCalls).toBe(1)
    }
    finally {
      vi.unstubAllGlobals()
    }
  })

  it('exposes focusNode, getPositions and getCanvas', () => {
    const { factory, created } = createFakeFactory()
    const wrapper = mount(PhysicsGraph, { props: { ...baseProps(), factory } })
    const api = wrapper.vm as unknown as { focusNode: (id: string) => void, getPositions: () => Record<string, NetworkPosition> }
    api.focusNode('b')
    expect(created[0].focused).toEqual(['b'])
    expect(api.getPositions().a).toEqual({ x: 0, y: 0 })
  })

  it('focuses a located node after newly visible graph data is synchronized', async () => {
    const { factory, created } = createFakeFactory()
    const wrapper = mount(PhysicsGraph, {
      props: { ...baseProps(), nodes: [makeNode('a')], edges: [], factory },
    })

    await wrapper.setProps({
      nodes: [makeNode('a'), makeNode('b')],
      edges: [makeEdge('a', 'b')],
      locatedNodeId: 'b',
    })

    expect(created[0].lastData.nodes).toHaveLength(2)
    expect(created[0].focused).toEqual(['b'])
  })

  it('provides zoom and reset controls without replacing the network', async () => {
    const { factory, created } = createFakeFactory()
    const wrapper = mount(PhysicsGraph, { props: { ...baseProps(), factory } })
    const controls = wrapper.findAll('.physics-graph-controls button')
    expect(controls).toHaveLength(3)
    await controls[0].trigger('click')
    expect(created[0].moveCalls.at(-1)).toMatchObject({ scale: 1.22, position: { x: 4, y: 6 } })
    await controls[1].trigger('click')
    expect(created[0].moveCalls.at(-1)).toMatchObject({ scale: 1 / 1.22 })
    await controls[2].trigger('click')
    expect(created[0].fitCalls).toBe(1)
  })

  it('emits speed and simultaneous flow count changes from the control sliders', async () => {
    const { factory } = createFakeFactory()
    const wrapper = mount(PhysicsGraph, { props: { ...baseProps(), edgeFlowSpeed: 1, edgeFlowCount: 1, factory } })
    const meters = wrapper.findAll('.physics-graph-flow-meter')
    expect(meters).toHaveLength(2)
    expect(meters[0].findAll('button')).toHaveLength(5)
    expect(meters[1].findAll('button')).toHaveLength(5)
    await wrapper.get('button[title="速度：较快"]').trigger('click')
    await wrapper.get('button[title="数量：多"]').trigger('click')
    expect(wrapper.emitted('flowControl')?.[0]).toEqual([{ speed: 4, count: 1 }])
    expect(wrapper.emitted('flowControl')?.[1]).toEqual([{ speed: 4, count: 5 }])
    expect(wrapper.get('.physics-graph-flow-field:first-child b').text()).toBe('较快')
    expect(wrapper.get('.physics-graph-flow-field:nth-child(2) b').text()).toBe('多')
  })

  it('does not auto-fit after the user has adjusted the view', () => {
    const { factory, created } = createFakeFactory()
    mount(PhysicsGraph, { props: { ...baseProps(), factory } })
    created[0].trigger('zoom')
    created[0].trigger('stabilized')
    expect(created[0].fitCalls).toBe(0)
  })

  it('freezes the hovered node while neighboring nodes continue swaying', () => {
    const frames: FrameRequestCallback[] = []
    const raf = vi.fn((callback: FrameRequestCallback) => {
      frames.push(callback)
      return frames.length
    })
    vi.stubGlobal('requestAnimationFrame', raf)
    try {
      const { factory, created } = createFakeFactory()
      mount(PhysicsGraph, { props: { ...baseProps(), factory } })
      created[0].trigger('stabilized')
      frames.shift()?.(1000)
      created[0].trigger('hoverNode', { node: 'b' })
      const moveCount = created[0].nodeMoveCalls.length
      frames.shift()?.(1100)
      const hoveredFrameMoves = created[0].nodeMoveCalls.slice(moveCount)
      expect(hoveredFrameMoves.some(move => move.nodeId === 'a')).toBe(true)
      expect(hoveredFrameMoves.some(move => move.nodeId === 'b')).toBe(false)
    }
    finally {
      vi.unstubAllGlobals()
    }
  })

  it('keeps sway active without flow and stops all motion when reduced', () => {
    const raf = vi.fn(() => 1)
    vi.stubGlobal('requestAnimationFrame', raf)
    try {
      const { factory } = createFakeFactory()
      const wrapper = mount(PhysicsGraph, { props: { ...baseProps(), edgeFlowEnabled: false, factory } })
      expect(raf).toHaveBeenCalledTimes(1)
      wrapper.unmount()
      raf.mockClear()
      mount(PhysicsGraph, { props: { ...baseProps(), edgeFlowEnabled: false, reduceMotion: true, factory } })
      expect(raf).not.toHaveBeenCalled()
    }
    finally {
      vi.unstubAllGlobals()
    }
  })
})
