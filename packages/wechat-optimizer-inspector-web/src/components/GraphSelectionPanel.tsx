// src/components/GraphSelectionPanel.tsx
import type { PropType } from 'vue'
import type { SemanticGraphEdge, SemanticGraphNode } from '../lib/graph-adapter'
import type { NodeDecisionSummary } from '../lib/node-decisions'
import { ChevronDown, LocateFixed } from '@lucide/vue'
import { defineComponent, ref } from 'vue'
import { shortPath } from '../lib/format'
import { canViewSource } from '../lib/graph-adapter'

export interface PanelRelations {
  inbound: SemanticGraphEdge[]
  outbound: SemanticGraphEdge[]
}

export interface CrossPackageRelation {
  edge: SemanticGraphEdge
  sourcePackage: string
  targetPackage: string
}

export function selectCrossPackageRelations(
  edges: readonly SemanticGraphEdge[],
  nodeIndex: ReadonlyMap<string, SemanticGraphNode>,
  selectedPackage: string,
): CrossPackageRelation[] {
  const packageOf = (nodeId: string) => nodeIndex.get(nodeId)?.subpackage ?? 'main'
  return edges.flatMap((edge) => {
    const sourcePackage = packageOf(edge.source)
    const targetPackage = packageOf(edge.target)
    if (sourcePackage === targetPackage || (sourcePackage !== selectedPackage && targetPackage !== selectedPackage))
      return []
    return [{ edge, sourcePackage, targetPackage }]
  })
}

export default defineComponent({
  name: 'GraphSelectionPanel',
  props: {
    node: { type: Object as PropType<SemanticGraphNode | undefined>, default: undefined },
    relations: { type: Object as PropType<PanelRelations>, required: true },
    allEdges: { type: Array as PropType<SemanticGraphEdge[]>, required: true },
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
    const crossPackageOpen = ref(true)
    const labelOf = (nodeId: string) => props.nodeIndex.get(nodeId)?.label ?? nodeId
    return () => {
      const node = props.node
      if (!node)
        return <aside class="selection-panel"><div class="selection-empty">选择图中节点查看详情</div></aside>
      const inbound = props.relations.inbound
      const outbound = props.relations.outbound
      const selectedPackage = node.subpackage ?? 'main'
      const crossPackageRelations = selectCrossPackageRelations(props.allEdges, props.nodeIndex, selectedPackage)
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
          <h2 title={node.path}>{node.label}</h2>
          <div class="tag-row">
            {node.sourceTags.map(tag => <span key={tag} class={`tag source ${node.source}`}>{tag}</span>)}
            {node.statusTags.map(tag => <span key={tag} class={`tag status ${tag.toLowerCase()}`}>{tag}</span>)}
          </div>
          {node.source === 'unresolved' && (
            <section class="unresolved-explanation" role="status">
              <strong>解析状态：未解析</strong>
              <dl class="selection-kv">
                <dt>原因</dt>
                <dd>{node.unresolvedMessage ?? '未提供具体原因（旧报告）'}</dd>
              </dl>
              {node.unresolvedReason && (
                <small>
                  代码：
                  {node.unresolvedReason}
                </small>
              )}
            </section>
          )}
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
          <div class="capsule-button-group selection-panel-actions" role="group" aria-label="节点操作">
            {canViewSource(node) && <button class="source-action" onClick={() => emit('source', node.id)}>查看源码</button>}
            <button onClick={() => emit('focus', node.id)}>聚焦此节点</button>
          </div>
          {props.focusedNodeId !== '' && (
            <p class="focus-hint">
              已聚焦
              {shortPath(labelOf(props.focusedNodeId), 32)}
              的邻域
            </p>
          )}
          <section class="cross-package-summary">
            <h3>
              <button
                class="cross-package-toggle"
                type="button"
                aria-expanded={crossPackageOpen.value}
                onClick={() => { crossPackageOpen.value = !crossPackageOpen.value }}
              >
                <span>跨包关系</span>
                <ChevronDown size={13} strokeWidth={1.8} aria-hidden="true" />
              </button>
              <small>{crossPackageRelations.length}</small>
            </h3>
            {crossPackageOpen.value && crossPackageRelations.map(({ edge, sourcePackage, targetPackage }) => {
              const targetNodeId = sourcePackage === selectedPackage ? edge.target : edge.source
              return (
                <button class="cross-package-row" key={edge.id} onClick={() => emit('locate', targetNodeId)}>
                  <span class="cross-package-route">
                    <b>{sourcePackage === 'main' ? '主包' : sourcePackage}</b>
                    <i>→</i>
                    <b>{targetPackage === 'main' ? '主包' : targetPackage}</b>
                  </span>
                  <code title={labelOf(edge.source)}>{labelOf(edge.source)}</code>
                  <i class="cross-package-arrow">→</i>
                  <code title={labelOf(edge.target)}>{labelOf(edge.target)}</code>
                </button>
              )
            })}
            {crossPackageOpen.value && crossPackageRelations.length === 0 && <span class="cross-package-empty">当前归属没有跨包关系</span>}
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
                        {labelOf(otherId)}
                      </code>
                      <button
                        class="locate-btn"
                        disabled={otherId === props.locatedNodeId}
                        title={otherId === props.locatedNodeId ? '已定位' : `定位到 ${labelOf(otherId)}`}
                        aria-label={otherId === props.locatedNodeId ? '已定位' : `定位到 ${labelOf(otherId)}`}
                        onClick={() => emit('locate', otherId)}
                      >
                        <LocateFixed size={13} strokeWidth={1.8} aria-hidden="true" />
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
