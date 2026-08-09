import type { PropType } from 'vue'
import type { GraphStageLink, LayoutGraphNode } from '../lib/graph-model'
import type { NodeDecisionSummary } from '../lib/node-decisions'
import { defineComponent } from 'vue'
import { shortPath } from '../lib/format'
import { createNodeRelationGroups } from '../lib/node-relations'

export default defineComponent({
  name: 'GraphSelectionPanel',
  props: {
    node: { type: Object as PropType<LayoutGraphNode | undefined>, default: undefined },
    links: { type: Array as PropType<GraphStageLink[]>, required: true },
    stage: { type: String, required: true },
    decisions: { type: Array as PropType<NodeDecisionSummary[]>, required: true },
  },
  emits: ['source'],
  setup(props, { emit }) {
    return () => {
      const node = props.node
      if (!node)
        return <aside class="selection-panel"><div class="selection-empty">选择图中节点查看详情</div></aside>
      const relationGroups = createNodeRelationGroups(node.id, props.links)
      const inbound = relationGroups[0].links
      const outbound = relationGroups[1].links
      return (
        <aside class="selection-panel">
          <div class="panel-heading">
            <strong>固定选择</strong>
            <small>{node.scope}</small>
          </div>
          <h2 title={node.label}>{shortPath(node.label, 48)}</h2>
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
          <button class="btn source-action" onClick={() => emit('source', node.id)}>查看源码</button>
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
            {relationGroups.map(group => (
              <div class={['relation-group', group.kind]} key={group.kind}>
                <h3>
                  <span>{group.label}</span>
                  <small>{group.links.length}</small>
                </h3>
                {group.links.slice(0, 8).map((link, index) => (
                  <code
                    key={`${link.source}-${link.target}-${index}`}
                    title={`${link.source} → ${link.target}`}
                  >
                    {group.kind === 'inbound' ? '← ' : '→ '}
                    {shortPath(group.kind === 'inbound' ? link.source : link.target, 32)}
                  </code>
                ))}
                {group.links.length === 0 && <span>{group.emptyLabel}</span>}
              </div>
            ))}
          </section>
        </aside>
      )
    }
  },
})
