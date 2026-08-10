import type { AnalysisStage, AnalysisStageBundle } from '@zero/wechat-optimizer-inspector/client'
import type { DiagnosticRow } from '../components/DiagnosticsList'
import type { GraphStageReport } from '../lib/graph-model'
import type { StrategyDecisionInput } from '../lib/node-decisions'
import { loadAnalysisBundle } from '@zero/wechat-optimizer-inspector/client'
import { computed, defineComponent, onMounted, ref, watch } from 'vue'
import BuildSettingsPanel from '../components/BuildSettingsPanel'
import DependencyGraph from '../components/DependencyGraph'
import DiagnosticsList from '../components/DiagnosticsList'
import GraphSelectionPanel from '../components/GraphSelectionPanel'
import PackageExplorer from '../components/PackageExplorer'
import { createGraphViewModel } from '../lib/graph-model'
import { selectNodeDecisions } from '../lib/node-decisions'
import { useBridge } from '../state/bridge'
import { useSourceModal } from '../state/source-modal'

const STAGE_LABELS: Record<string, string> = {
  before: '优化前',
  plan: '规划',
  after: '优化后',
}

export default defineComponent({
  name: 'AnalysisView',
  setup() {
    const bridge = useBridge()
    const modal = useSourceModal()

    const stage = ref<AnalysisStage>('after')
    const bundle = ref<AnalysisStageBundle>()
    const loading = ref(false)
    const error = ref<string>()

    const explorerQuery = ref('')
    const selectedGroup = ref('')
    const selectedNodeId = ref('')
    let refreshSequence = 0

    const refresh = async () => {
      if (bridge.state.phase !== 'ready')
        return
      const sequence = ++refreshSequence
      const requestedStage = stage.value
      loading.value = true
      error.value = undefined
      try {
        const nextBundle = await loadAnalysisBundle(bridge.ensureApp().client, requestedStage)
        if (sequence !== refreshSequence || requestedStage !== stage.value)
          return
        if (!nextBundle.availableStages.includes(requestedStage) && nextBundle.availableStages.length > 0) {
          const fallbackStage = nextBundle.availableStages[nextBundle.availableStages.length - 1]
          const fallbackBundle = await loadAnalysisBundle(bridge.ensureApp().client, fallbackStage)
          if (sequence !== refreshSequence || stage.value !== requestedStage)
            return
          stage.value = fallbackStage
          bundle.value = fallbackBundle
        }
        else {
          bundle.value = nextBundle
        }
      }
      catch (refreshError) {
        if (sequence !== refreshSequence)
          return
        error.value = refreshError instanceof Error ? refreshError.message : '加载分析数据失败。'
      }
      finally {
        if (sequence === refreshSequence)
          loading.value = false
      }
    }

    const graphModel = computed(() => {
      const report = bundle.value?.report as unknown as GraphStageReport | undefined
      if (!report || !Array.isArray(report.nodes) || !Array.isArray(report.links))
        return undefined
      return createGraphViewModel(report, {
        selectedGroup: selectedGroup.value,
        selectedNodeId: selectedNodeId.value,
        query: explorerQuery.value,
      })
    })
    const selectedNode = computed(() => graphModel.value?.nodes.find(node => node.id === selectedNodeId.value))
    const selectedNodeDecisions = computed(() => selectNodeDecisions(
      selectedNode.value,
      (bundle.value?.decisions ?? []) as unknown as StrategyDecisionInput[],
    ))

    watch(graphModel, (model) => {
      if (!model)
        return
      if (!selectedGroup.value || !model.groups.some(group => group.items.some(item => item.key === selectedGroup.value))) {
        selectedGroup.value = model.selectedGroup
      }
      if (!selectedNodeId.value || !model.nodes.some(node => node.id === selectedNodeId.value)) {
        selectedNodeId.value = model.nodes.find(node => !node.dimmed)?.id ?? model.nodes[0]?.id ?? ''
      }
    }, { immediate: true })

    onMounted(() => {
      void refresh()
    })
    watch(() => bridge.state.lastLiveAt, () => {
      void refresh()
    })
    watch(() => bridge.state.phase, (phase) => {
      if (phase === 'ready')
        void refresh()
    })

    return () => {
      if (error.value)
        return <div class="alert error">{error.value}</div>
      if (!bundle.value)
        return <div class="placeholder">{loading.value ? '加载中…' : '暂无数据'}</div>

      const available = bundle.value.availableStages
      const graph = graphModel.value
      return (
        <div class="analysis-page">
          <div class="analysis-topbar">
            <div class="tabs">
              {available.map(item => (
                <button
                  key={item}
                  class={item === stage.value ? 'active' : ''}
                  onClick={() => {
                    stage.value = item
                    void refresh()
                  }}
                >
                  {STAGE_LABELS[item] ?? item}
                </button>
              ))}
            </div>
            <span class="analysis-title">
              依赖 Graph ·
              {graph?.nodes.length ?? 0}
              {' '}
              可见节点
            </span>
            <span style="flex:1" />
            <button class="btn secondary" style="margin:4px 0" disabled={loading.value} onClick={() => void refresh()}>
              {loading.value ? '刷新中…' : '刷新'}
            </button>
          </div>

          {graph
            ? (
                <section class="analysis-workspace">
                  <PackageExplorer
                    groups={graph.groups}
                    selected={graph.selectedGroup}
                    query={explorerQuery.value}
                    onSelect={(key: string) => {
                      selectedGroup.value = key
                      selectedNodeId.value = ''
                    }}
                    onUpdate:query={(value: string) => { explorerQuery.value = value }}
                  />
                  <DependencyGraph model={graph} selectedNodeId={selectedNodeId.value} onSelect={(nodeId: string) => { selectedNodeId.value = nodeId }} />
                  <GraphSelectionPanel
                    node={selectedNode.value}
                    links={graph.links}
                    stage={stage.value}
                    decisions={selectedNodeDecisions.value}
                    onSource={(nodeId: string) => void modal.open(nodeId)}
                  />
                </section>
              )
            : <div class="placeholder graph-placeholder">当前阶段没有标准化 Graph 数据</div>}

          <div class="analysis-details">
            <BuildSettingsPanel />
            <div class="section">
              <h2>
                诊断（
                {(bundle.value.diagnostics ?? []).length}
                ）
              </h2>
              <DiagnosticsList diagnostics={(bundle.value.diagnostics ?? []) as DiagnosticRow[]} />
            </div>
          </div>
        </div>
      )
    }
  },
})
