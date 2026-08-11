import type { NetworkEvents } from 'vis-network'
import type { NetworkFactory, NetworkLike, NetworkPosition } from '../components/PhysicsGraph'
import { DataSet } from 'vis-data'
import { Network } from 'vis-network'

interface VisItem {
  id: string
  [key: string]: unknown
}

/** 真实 vis-network 工厂：使用 DataSet 增量同步可见子集。仅浏览器环境使用。 */
export function createVisNetworkFactory(): NetworkFactory {
  return {
    create(container, options) {
      const nodes = new DataSet<VisItem>([])
      const edges = new DataSet<VisItem>([])
      const nodeSnapshots = new Map<string, VisItem>()
      const edgeSnapshots = new Map<string, VisItem>()
      const network = new Network(container, { nodes, edges } as never, options as never)
      const api: NetworkLike = {
        on: (event, handler) => network.on(event as NetworkEvents, handler as never),
        off: (event, handler) => network.off(event as NetworkEvents, handler as never),
        destroy: () => network.destroy(),
        setData: (data) => {
          syncDataSet(nodes, nodeSnapshots, data.nodes as VisItem[])
          syncDataSet(edges, edgeSnapshots, data.edges as VisItem[])
        },
        getPositions: () => network.getPositions() as Record<string, NetworkPosition>,
        canvasToDOM: position => network.canvasToDOM(position),
        focus: (nodeId, focusOptions) => network.focus(nodeId, {
          scale: 0.85,
          animation: { duration: 400, easingFunction: 'easeInOutQuad' },
          ...focusOptions,
        } as never),
        stabilize: iterations => network.stabilize(iterations),
        setOptions: nextOptions => network.setOptions(nextOptions as never),
        redraw: () => network.redraw(),
        getScale: () => network.getScale(),
        getViewPosition: () => network.getViewPosition(),
        moveTo: moveOptions => network.moveTo(moveOptions as never),
        moveNode: (nodeId, x, y) => network.moveNode(nodeId, x, y),
        fit: fitOptions => network.fit(fitOptions as never),
        getCanvas: () => container.querySelector('canvas') ?? undefined,
      }
      return api
    },
  }
}

function syncDataSet(dataSet: DataSet<VisItem>, snapshots: Map<string, VisItem>, items: VisItem[]) {
  const incoming = new Map(items.map(item => [item.id, item]))
  const removals = dataSet.getIds().filter(id => !incoming.has(String(id)))
  if (removals.length > 0) {
    dataSet.remove(removals)
    for (const id of removals)
      snapshots.delete(String(id))
  }

  const updates = items.filter((item) => {
    const previous = snapshots.get(item.id)
    return !previous || !shallowEqual(previous, item)
  })
  if (updates.length > 0) {
    dataSet.update(updates)
    for (const item of updates)
      snapshots.set(item.id, item)
  }
}

function shallowEqual(left: VisItem, right: VisItem): boolean {
  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)
  return leftKeys.length === rightKeys.length && leftKeys.every(key => left[key] === right[key])
}
