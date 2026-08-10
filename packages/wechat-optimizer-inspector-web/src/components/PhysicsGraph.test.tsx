// @vitest-environment happy-dom
import type { SemanticGraphEdge, SemanticGraphNode } from '../lib/graph-adapter'
import type { NetworkFactory, NetworkLike, NetworkPosition } from './PhysicsGraph'
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { defaultGraphPreferences } from '../lib/graph-preferences'
import PhysicsGraph from './PhysicsGraph'

interface FakeNetwork extends NetworkLike {
  destroyed: boolean
  lastData: { nodes: unknown[], edges: unknown[] }
  focused: string[]
  stabilizedCalls: number
  trigger: (event: string, params?: { nodes?: string[], node?: string }) => void
}

function createFakeFactory() {
  const created: FakeNetwork[] = []
  const factory: NetworkFactory = {
    create() {
      const handlers = new Map<string, (params?: { nodes?: string[], node?: string }) => void>()
      const network: FakeNetwork = {
        destroyed: false,
        lastData: { nodes: [], edges: [] },
        focused: [],
        stabilizedCalls: 0,
        on: vi.fn((event, handler) => { handlers.set(event, handler) }),
        off: vi.fn((event) => { handlers.delete(event) }),
        destroy: vi.fn(() => { network.destroyed = true }),
        setData: vi.fn((data) => { network.lastData = data as { nodes: unknown[], edges: unknown[] } }),
        getPositions: vi.fn(() => ({ a: { x: 0, y: 0 }, b: { x: 10, y: 10 } } as Record<string, NetworkPosition>)),
        canvasToDOM: vi.fn(position => ({ x: position.x + 1, y: position.y + 1 })),
        focus: vi.fn(nodeId => network.focused.push(nodeId)),
        stabilize: vi.fn(() => { network.stabilizedCalls += 1 }),
        getCanvas: vi.fn(() => undefined),
        trigger: (event, params) => handlers.get(event)?.(params),
      }
      created.push(network)
      return network
    },
  }
  return { factory, created }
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
  it('creates the network and syncs mapped data', () => {
    const { factory, created } = createFakeFactory()
    mount(PhysicsGraph, { props: { ...baseProps(), factory } })
    expect(created).toHaveLength(1)
    const data = created[0].lastData
    expect(data.nodes).toHaveLength(2)
    expect(data.edges).toHaveLength(1)
    expect((data.edges[0] as { from: string, to: string }).from).toBe('a')
  })

  it('emits pin when a node is clicked', async () => {
    const { factory, created } = createFakeFactory()
    const wrapper = mount(PhysicsGraph, { props: { ...baseProps(), factory } })
    created[0].trigger('click', { nodes: ['b'] })
    expect(wrapper.emitted('pin')?.[0]).toEqual(['b'])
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

  it('destroys the network and unbinds events on unmount', () => {
    const { factory, created } = createFakeFactory()
    const wrapper = mount(PhysicsGraph, { props: { ...baseProps(), factory } })
    wrapper.unmount()
    expect(created[0].destroyed).toBe(true)
    expect(created[0].off).toHaveBeenCalled()
  })

  it('exposes focusNode, getPositions and getCanvas', () => {
    const { factory, created } = createFakeFactory()
    const wrapper = mount(PhysicsGraph, { props: { ...baseProps(), factory } })
    const api = wrapper.vm as unknown as { focusNode: (id: string) => void, getPositions: () => Record<string, NetworkPosition> }
    api.focusNode('b')
    expect(created[0].focused).toEqual(['b'])
    expect(api.getPositions().a).toEqual({ x: 0, y: 0 })
  })

  it('does not start the flow loop when flow is disabled or motion is reduced', () => {
    const raf = vi.fn(() => 1)
    vi.stubGlobal('requestAnimationFrame', raf)
    try {
      const { factory } = createFakeFactory()
      mount(PhysicsGraph, { props: { ...baseProps(), factory } })
      expect(raf).not.toHaveBeenCalled()
    }
    finally {
      vi.unstubAllGlobals()
    }
  })
})
