// src/components/GraphSelectionPanel.tsx
import type { PropType } from 'vue'
import type { SemanticGraphEdge, SemanticGraphNode } from '../lib/graph-adapter'
import type { NodeDecisionSummary } from '../lib/node-decisions'
import { defineComponent } from 'vue'
import { shortPath } from '../lib/format'

export interface PanelRelations {
  inbound: SemanticGraphEdge[]
  outbound: SemanticGraphEdge[]
}

export default defineComponent({
  name: 'GraphSelectionPanel',
  props: {
    node: { type: Object as PropType<SemanticGraphNode | undefined>, default: undefined },
    relations: { type: Object as PropType<PanelRelations>, required: true },
    nodeIndex: { type: Object as PropType<Map<string, SemanticGraphNode>>, required: true },
    stage: { type: String, required: true },
    decisions: { type: Array as PropType<NodeDecisionSummary[]>, required: true },
    locatedNodeId: { type: String, default: '' },
    focusedNodeId: { type: String, default: '' },
  },
  emits: {
    source: (nodeId: string) => typeof nodeId === 'string',
    locate: (nodeId: string) => typeof nodeId === 'string',
    focus: (nodeId: string) => typeof nodeId === 'string',
  },
  setup(props, { emit }) {
    const labelOf = (nodeId: string) => props.nodeIndex.get(nodeId)?.label ?? nodeId
    return () => {
      const node = props.node
      if (!node)
        return <aside class="selection-panel"><div class="selection-empty">选择图中节点查看详情</div></aside>
      const inbound = props.relations.inbound
      const outbound = props.relations.outbound
      const groups = [
        { kind: 'inbound', label: '被引用关系', emptyLabel: '当前节点没有被其他模块引用', links: inbound },
        { kind: 'outbound', label: '引用关系', emptyLabel: '当前节点没有引用其他模块', links: outbound },
      ]
      return (
        <aside class="selection-panel">
          <div class="panel-heading">
            <strong>固定选择</strong>
            <small>{node.subpackage ?? node.chunk ?? '主包'}</small>
          </div>
          <h2 title={node.path}>{shortPath(node.label, 48)}</h2>
          <div class="tag-row">
            {node.sourceTags.map(tag => <span key={tag} class={`tag source ${node.source}`}>{tag}</span>)}
            {node.statusTags.map(tag => <span key={tag} class={`tag status ${tag.toLowerCase()}`}>{tag}</span>)}
          </div>
          <dl class="selection-kv">
            <dt>阶段</dt>
            <dd>{props.stage}</dd>
            <dt>归属</dt>
            <dd>{node.subpackage ?? node.chunk ?? '主包'}</dd>
            <dt>npm 包</dt>
            <dd>{node.packageName ?? '-'}</dd>
            <dt>关系</dt>
            <dd>
              {inbound.length}
              {' '}
              入 /
              {' '}
              {outbound.length}
              {' '}
              出
            </dd>
          </dl>
          <section class="strategy-summary">
            <h3>策略决策</h3>
            {props.decisions.map(decision => (
              <article key={decision.key}>
                <div>
                  <b>{decision.strategyName}</b>
                  <span class={`badge ${decision.status}`}>{decision.status}</span>
                </div>
                <dl class="selection-kv">
                  <dt>目标</dt>
                  <dd>{decision.target}</dd>
                  <dt>原因</dt>
                  <dd>{decision.reason}</dd>
                </dl>
                <small>{decision.match === 'module' ? '当前模块' : `包级汇总 · ${decision.count} 个模块`}</small>
              </article>
            ))}
            {props.decisions.length === 0 && <span>当前节点没有策略决策</span>}
          </section>
          <div class="panel-actions">
            <button class="btn source-action" onClick={() => emit('source', node.id)}>查看源码</button>
            <button class="btn secondary" onClick={() => emit('focus', node.id)}>聚焦此节点</button>
          </div>
          {props.focusedNodeId !== '' && (
            <p class="focus-hint">
              已聚焦
              {shortPath(labelOf(props.focusedNodeId), 32)}
              的邻域
            </p>
          )}
          <section class="placement-timeline">
            <h3>Placement timeline</h3>
            <div>
              <i class="before" />
              <b>before</b>
              <p>记录构建前的原始依赖归属。</p>
            </div>
            <div>
              <i class="plan" />
              <b>plan</b>
              <p>按策略计算目标包和冲突结果。</p>
            </div>
            <div>
              <i class="after" />
              <b>after</b>
              <p>使用最终产物验证依赖位置。</p>
            </div>
          </section>
          <section class="relation-summary">
            {groups.map(group => (
              <div class={['relation-group', group.kind]} key={group.kind}>
                <h3>
                  <span>{group.label}</span>
                  <small>{group.links.length}</small>
                </h3>
                {group.links.map((edge) => {
                  const otherId = group.kind === 'inbound' ? edge.source : edge.target
                  return (
                    <div class="relation-row" key={edge.id}>
                      <code title={`${edge.source} → ${edge.target}`}>
                        {group.kind === 'inbound' ? '← ' : '→ '}
                        {shortPath(labelOf(otherId), 32)}
                      </code>
                      <button
                        class="locate-btn"
                        disabled={otherId === props.locatedNodeId}
                        onClick={() => emit('locate', otherId)}
                      >
                        定位
                      </button>
                    </div>
                  )
                })}
                {group.links.length === 0 && <span>{group.emptyLabel}</span>}
              </div>
            ))}
          </section>
        </aside>
      )
    }
  },
})
