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
      const network = new Network(container, { nodes, edges } as never, options as never)
      const api: NetworkLike = {
        on: (event, handler) => network.on(event as NetworkEvents, handler as never),
        off: (event, handler) => network.off(event as NetworkEvents, handler as never),
        destroy: () => network.destroy(),
        setData: (data) => {
          syncDataSet(nodes, data.nodes as VisItem[])
          syncDataSet(edges, data.edges as VisItem[])
        },
        getPositions: () => network.getPositions() as Record<string, NetworkPosition>,
        canvasToDOM: position => network.canvasToDOM(position),
        focus: (nodeId, focusOptions) => network.focus(nodeId, {
          scale: 0.85,
          animation: { duration: 400, easingFunction: 'easeInOutQuad' },
          ...focusOptions,
        } as never),
        stabilize: iterations => network.stabilize(iterations),
        getCanvas: () => container.querySelector('canvas') ?? undefined,
      }
      return api
    },
  }
}

function syncDataSet(dataSet: DataSet<VisItem>, items: VisItem[]) {
  const incoming = new Map(items.map(item => [item.id, item]))
  const removals = dataSet.getIds().filter(id => !incoming.has(String(id)))
  if (removals.length > 0)
    dataSet.remove(removals)
  dataSet.update([...incoming.values()])
}
