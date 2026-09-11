// src/components/GraphTooltip.tsx
import type { PropType } from 'vue'
import type { SemanticGraphNode } from '../lib/graph-adapter'
import { createCommentVNode, defineComponent, onBeforeUnmount, ref, watch } from 'vue'
import { primaryStatusTag } from '../lib/graph-adapter'

const SOURCE_LABELS: Record<string, string> = {
  source: 'Source',
  npm: 'NPM',
  chunk: 'Chunk',
  virtual: 'Virtual',
  asset: 'Asset',
  unresolved: 'Unresolved',
}
const FILE_TYPE_LABELS: Record<string, string> = {
  vue: 'Vue',
  ts: 'TypeScript',
  js: 'JavaScript',
  json: 'JSON',
  css: 'CSS',
  wxml: 'WXML',
  wxss: 'WXSS',
  image: '图片',
  font: '字体',
  other: 'Other',
}

export default defineComponent({
  name: 'GraphTooltip',
  props: {
    node: { type: Object as PropType<SemanticGraphNode | undefined>, default: undefined },
    x: { type: Number, default: 0 },
    y: { type: Number, default: 0 },
  },
  setup(props) {
    const position = ref({ x: props.x + 14, y: props.y + 14 })
    const dragging = ref(false)
    let dragOffset = { x: 0, y: 0 }

    watch(() => [props.x, props.y] as const, ([x, y]) => {
      if (!dragging.value)
        position.value = { x: x + 14, y: y + 14 }
    })

    const onPointerMove = (event: PointerEvent) => {
      if (!dragging.value)
        return
      position.value = { x: event.clientX - dragOffset.x, y: event.clientY - dragOffset.y }
    }
    const stopDragging = () => {
      dragging.value = false
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', stopDragging)
    }
    const startDragging = (event: PointerEvent) => {
      const target = event.currentTarget as HTMLElement
      const rect = target.closest('.graph-tooltip')?.getBoundingClientRect()
      if (!rect)
        return
      dragging.value = true
      dragOffset = { x: event.clientX - rect.left, y: event.clientY - rect.top }
      window.addEventListener('pointermove', onPointerMove)
      window.addEventListener('pointerup', stopDragging)
    }
    onBeforeUnmount(stopDragging)

    return () => {
      const node = props.node
      if (!node)
        return createCommentVNode('v-if')
      const statusTag = primaryStatusTag(node.statusTags)
      return (
        <div class={{ 'graph-tooltip': true, 'dragging': dragging.value }} role="tooltip" style={{ left: `${position.value.x}px`, top: `${position.value.y}px` }}>
          <div class="graph-tooltip-heading" onPointerdown={startDragging}>
            <i class={`graph-tooltip-source ${node.source}`} />
            <strong title={node.path}>{node.label}</strong>
          </div>
          <small class="graph-tooltip-kind">
            {FILE_TYPE_LABELS[node.fileType] ?? node.fileType}
            {' · '}
            {SOURCE_LABELS[node.source] ?? node.source}
          </small>
          {node.source === 'unresolved' && (
            <p class="graph-tooltip-unresolved" role="status">
              解析失败：
              {node.unresolvedMessage ?? '未提供具体原因（旧报告）'}
            </p>
          )}
          <dl>
            <dt>归属</dt>
            <dd>{node.subpackage ?? node.chunk ?? '主包'}</dd>
            <dt>关系</dt>
            <dd>
              {node.inDegree}
              {' 入 / '}
              {node.outDegree}
              {' 出'}
            </dd>
          </dl>
          <div class="graph-tooltip-tags">
            <span class={`tag source ${node.source}`}>{node.sourceTags[0]}</span>
            {statusTag && <span class={`tag status ${statusTag.toLowerCase()}`}>{statusTag}</span>}
          </div>
        </div>
      )
    }
  },
})
