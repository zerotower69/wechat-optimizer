// src/components/GraphTooltip.tsx
import type { PropType } from 'vue'
import type { SemanticGraphNode } from '../lib/graph-adapter'
import { createCommentVNode, defineComponent } from 'vue'
import { shortPath } from '../lib/format'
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
    return () => {
      const node = props.node
      if (!node)
        return createCommentVNode('v-if')
      const statusTag = primaryStatusTag(node.statusTags)
      return (
        <div class="graph-tooltip" role="tooltip" style={{ left: `${props.x + 14}px`, top: `${props.y + 14}px` }}>
          <strong>{shortPath(node.label, 40)}</strong>
          <dl>
            <dt>类型</dt>
            <dd>
              {FILE_TYPE_LABELS[node.fileType] ?? node.fileType}
              {' · '}
              {SOURCE_LABELS[node.source] ?? node.source}
            </dd>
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
