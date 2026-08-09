import type { PropType } from 'vue'
import type { GraphViewModel, LayoutGraphNode } from '../lib/graph-model'
import { defineComponent, ref } from 'vue'

const GRAPH_EXPORT_STYLES = `
  .graph-edge { fill: none; stroke: #70869b; stroke-width: 1.2; opacity: .68; }
  .graph-edge.active { stroke: #7be5ad; stroke-width: 2; opacity: 1; stroke-dasharray: 6 8; }
  .graph-node rect { fill: #182431; stroke: #44586c; stroke-width: 1.2; }
  .graph-node circle { fill: #5aa7ff; }
  .graph-node.third-party circle { fill: #d7a84d; }
  .graph-node.subpackage circle { fill: #4bd28a; }
  .graph-node text { fill: #e4edf5; font: 10px ui-monospace, SFMono-Regular, Menlo, monospace; }
  .graph-node .node-meta { fill: #91a2b3; font-size: 8px; }
  .graph-node.selected rect { fill: #1c3040; stroke: #4bd28a; stroke-width: 1.8; }
  .graph-node.dimmed { opacity: .58; }
  .graph-empty { fill: #91a2b3; font-size: 12px; }
`

export default defineComponent({
  name: 'DependencyGraph',
  props: {
    model: { type: Object as PropType<GraphViewModel>, required: true },
    selectedNodeId: { type: String, default: '' },
  },
  emits: ['select'],
  setup(props, { emit }) {
    const viewport = ref<HTMLElement>()
    const graphSvg = ref<SVGSVGElement>()
    const zoom = ref(1)

    const toggleFullscreen = async () => {
      if (document.fullscreenElement)
        await document.exitFullscreen()
      else await viewport.value?.requestFullscreen?.()
    }

    const exportGraph = (format: 'svg' | 'png') => {
      const svg = graphSvg.value
      if (!svg)
        return
      const source = new XMLSerializer().serializeToString(svg)
      if (format === 'svg')
        return download(new Blob([source], { type: 'image/svg+xml;charset=utf-8' }), `dependency-graph-${props.model.stage}.svg`)
      const image = new Image()
      const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml;charset=utf-8' }))
      image.onload = () => {
        const canvas = document.createElement('canvas')
        canvas.width = props.model.width * 2
        canvas.height = props.model.height * 2
        const context = canvas.getContext('2d')
        if (!context)
          return URL.revokeObjectURL(url)
        context.fillStyle = '#101821'
        context.fillRect(0, 0, canvas.width, canvas.height)
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        canvas.toBlob((blob) => {
          if (blob)
            download(blob, `dependency-graph-${props.model.stage}.png`)
        }, 'image/png')
        URL.revokeObjectURL(url)
      }
      image.src = url
    }

    return () => {
      const nodesById = new Map(props.model.nodes.map(node => [node.id, node]))
      return (
        <section class="dependency-graph" ref={viewport}>
          <header class="graph-head">
            <div>
              <strong>Focused dependency path</strong>
              <span>当前包、直接依赖和可见归属关系。</span>
            </div>
            <div class="graph-actions">
              <button onClick={() => { zoom.value = Math.max(0.6, zoom.value - 0.1) }}>−</button>
              <code>
                {Math.round(zoom.value * 100)}
                %
              </code>
              <button onClick={() => { zoom.value = Math.min(1.8, zoom.value + 0.1) }}>+</button>
              <button onClick={() => void toggleFullscreen()}>全屏</button>
              <button onClick={() => exportGraph('svg')}>导出 SVG</button>
              <button onClick={() => exportGraph('png')}>截图 PNG</button>
            </div>
          </header>
          <div class="graph-stage">
            <svg
              ref={graphSvg}
              class="graph-svg"
              xmlns="http://www.w3.org/2000/svg"
              viewBox={`0 0 ${props.model.width} ${props.model.height}`}
              style={{ width: `${props.model.width * zoom.value}px`, height: `${props.model.height * zoom.value}px` }}
            >
              <defs>
                <style>{GRAPH_EXPORT_STYLES}</style>
                <pattern id="graph-grid" width="24" height="24" patternUnits="userSpaceOnUse">
                  <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#243544" stroke-width="0.6" opacity="0.55" />
                </pattern>
                <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="#7990a7" />
                </marker>
              </defs>
              <rect width={props.model.width} height={props.model.height} fill="#101821" />
              <rect width={props.model.width} height={props.model.height} fill="url(#graph-grid)" />
              {props.model.links.map((link, index) => {
                const source = nodesById.get(link.source)
                const target = nodesById.get(link.target)
                if (!source || !target)
                  return null
                const active = props.selectedNodeId === source.id || props.selectedNodeId === target.id
                return <path key={`${link.source}-${link.target}-${index}`} class={active ? 'graph-edge active' : 'graph-edge'} d={edgePath(source, target)} marker-end="url(#arrow)" />
              })}
              {props.model.nodes.map(node => (
                <g
                  key={node.id}
                  class={['graph-node', node.lane, node.dimmed && 'dimmed', props.selectedNodeId === node.id && 'selected']}
                  transform={`translate(${node.x} ${node.y})`}
                  role="button"
                  tabindex="0"
                  onClick={() => emit('select', node.id)}
                  onKeydown={(event: KeyboardEvent) => {
                    if (event.key === 'Enter' || event.key === ' ')
                      emit('select', node.id)
                  }}
                >
                  <rect width="190" height="52" rx="7" />
                  <circle cx="15" cy="17" r="4" />
                  <text x="27" y="20">{truncate(node.label, 26)}</text>
                  <text class="node-meta" x="15" y="39">{truncate(nodeMeta(node), 31)}</text>
                  <title>{node.label}</title>
                </g>
              ))}
              {props.model.nodes.length === 0 && <text class="graph-empty" x="50%" y="50%" text-anchor="middle">当前阶段没有可展示的节点</text>}
            </svg>
          </div>
          <footer class="graph-legend">
            <span>
              <i class="scope-dot main" />
              主包
            </span>
            <span>
              <i class="scope-dot third-party" />
              node_modules
            </span>
            <span>
              <i class="scope-dot subpackage" />
              分包
            </span>
          </footer>
        </section>
      )
    }
  },
})

function edgePath(source: LayoutGraphNode, target: LayoutGraphNode): string {
  const sx = source.x + 190
  const sy = source.y + 26
  const tx = target.x
  const ty = target.y + 26
  const bend = Math.max(40, Math.abs(tx - sx) * 0.45)
  return `M ${sx} ${sy} C ${sx + bend} ${sy}, ${tx - bend} ${ty}, ${tx} ${ty}`
}

function nodeMeta(node: LayoutGraphNode): string {
  return node.subpackage ?? node.packageName ?? node.chunk ?? node.scope ?? 'module'
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value
}

function download(blob: Blob, filename: string) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
