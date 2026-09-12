// src/pages/AnalysisView.tsx
import type { AnalysisStage, AnalysisStageBundle } from '@kaitow/wechat-optimizer-inspector/client'
import type { DiagnosticRow } from '../components/DiagnosticsList'
import type { HoverPayload, PhysicsGraphExposed } from '../components/PhysicsGraph'
import type { SemanticGraph } from '../lib/graph-adapter'
import type { GraphStageReport } from '../lib/graph-model'
import type { GraphPreferences } from '../lib/graph-preferences'
import type { StrategyDecisionInput } from '../lib/node-decisions'
import { loadAnalysisBundle } from '@kaitow/wechat-optimizer-inspector/client'
import { computed, defineComponent, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import DiagnosticsList from '../components/DiagnosticsList'
import GraphSelectionPanel from '../components/GraphSelectionPanel'
import GraphSettingsModal from '../components/GraphSettingsModal'
import GraphTooltip from '../components/GraphTooltip'
import PackageExplorer from '../components/PackageExplorer'
import PhysicsGraph from '../components/PhysicsGraph'
import { applyMovedVerification, createSemanticGraph } from '../lib/graph-adapter'
import { buildSvgSnapshot, downloadBlob, exportCanvasPng } from '../lib/graph-export'
import { createGraphFocusController } from '../lib/graph-focus'
import { createRelationIndex } from '../lib/graph-index'
import { createExplorerGroups } from '../lib/graph-model'
import { getPhysicsOptions, resolveAnimation, toVisPhysicsOptions } from '../lib/graph-physics'
import {
  defaultGraphPreferences,
  deriveProjectKey,
  loadStoredPreferences,
  saveStoredPreferences,
} from '../lib/graph-preferences'
import { computeVisibleNodeIds, visibleEdges } from '../lib/graph-visibility'
import { selectNodeDecisions } from '../lib/node-decisions'
import { createVisNetworkFactory } from '../lib/vis-network-factory'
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
    const router = useRouter()
    const modal = useSourceModal()
    const focus = createGraphFocusController()
    const networkFactory = createVisNetworkFactory()

    const stage = ref<AnalysisStage>('after')
    const bundle = shallowRef<AnalysisStageBundle>()
    const semanticGraph = shallowRef<SemanticGraph>()
    const loading = ref(false)
    const error = ref<string>()

    const explorerQuery = ref('')
    const debouncedExplorerQuery = ref('')
    const selectedGroup = ref('')
    const prefs = ref<GraphPreferences>(defaultGraphPreferences())
    const projectKey = ref('default')
    const settingsOpen = ref(false)
    const hover = ref<HoverPayload>()
    const pinnedTooltip = ref<HoverPayload>()
    const notice = ref<string>()
    const systemReducedMotion = ref(false)
    const physicsGraphRef = ref<InstanceType<typeof PhysicsGraph>>()
    const graphCardRef = ref<HTMLElement>()
    let refreshSequence = 0
    let noticeTimer: ReturnType<typeof setTimeout> | undefined
    let explorerQueryTimer: ReturnType<typeof setTimeout> | undefined

    const refresh = async () => {
      if (bridge.state.phase !== 'ready')
        return
      const sequence = ++refreshSequence
      const requestedStage = stage.value
      loading.value = true
      error.value = undefined
      try {
        const client = bridge.ensureApp().client
        const nextBundle = await loadAnalysisBundle(client, requestedStage)
        if (sequence !== refreshSequence || requestedStage !== stage.value)
          return
        let resolvedBundle = nextBundle
        if (!nextBundle.availableStages.includes(requestedStage) && nextBundle.availableStages.length > 0) {
          const fallbackStage = nextBundle.availableStages[nextBundle.availableStages.length - 1]
          const fallbackBundle = await loadAnalysisBundle(client, fallbackStage)
          if (sequence !== refreshSequence || stage.value !== requestedStage)
            return
          stage.value = fallbackStage
          resolvedBundle = fallbackBundle
        }
        bundle.value = resolvedBundle
        const report = resolvedBundle.report as unknown as GraphStageReport | undefined
        let before: GraphStageReport | undefined
        if (resolvedBundle.stage !== 'before') {
          const beforeBundle = await loadAnalysisBundle(client, 'before').catch(() => undefined)
          before = beforeBundle?.report as unknown as GraphStageReport | undefined
        }
        if (sequence !== refreshSequence)
          return
        if (!report || !Array.isArray(report.nodes) || !Array.isArray(report.links)) {
          semanticGraph.value = undefined
          return
        }
        const decisions = (resolvedBundle.decisions ?? []) as unknown as StrategyDecisionInput[]
        const graph = createSemanticGraph({ report, beforeReport: before, decisions })
        semanticGraph.value = graph
        void applyMovedVerification(graph, async (nodeId) => {
          try {
            const resolved = await client.resolveSource(nodeId) as { resolved: boolean }
            return resolved.resolved
          }
          catch {
            return false
          }
        }).then((verified) => {
          if (sequence === refreshSequence && semanticGraph.value === graph)
            semanticGraph.value = verified
        })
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

    const relationIndex = computed(() => createRelationIndex(semanticGraph.value?.edges ?? []))
    const animation = computed(() => resolveAnimation(prefs.value, systemReducedMotion.value))
    const physicsOptions = computed(() => toVisPhysicsOptions(getPhysicsOptions(prefs.value.physicsPreset)))
    const visibility = computed(() => {
      const graph = semanticGraph.value
      if (!graph)
        return { visibleNodeIds: new Set<string>(), truncated: false }
      return computeVisibleNodeIds({
        graph,
        index: relationIndex.value,
        selectedGroup: selectedGroup.value,
        query: debouncedExplorerQuery.value,
        focusedNodeId: focus.state.value.focusedNodeId,
        pinnedNodeId: focus.state.value.pinnedNodeId,
        locatedNodeId: focus.state.value.locatedNodeId,
        maxVisibleNodes: prefs.value.maxVisibleNodes,
      })
    })
    const visibleNodes = computed(() =>
      (semanticGraph.value?.nodes ?? []).filter(node => visibility.value.visibleNodeIds.has(node.id)))
    const visibleEdgeList = computed(() => visibleEdges(semanticGraph.value?.edges ?? [], visibility.value.visibleNodeIds))
    const pinnedNode = computed(() => semanticGraph.value?.nodeIndex.get(focus.state.value.pinnedNodeId))
    const activeTooltip = computed(() => hover.value ?? pinnedTooltip.value)
    const tooltipNode = computed(() => semanticGraph.value?.nodeIndex.get(activeTooltip.value?.nodeId ?? ''))
    const pinnedDecisions = computed(() => selectNodeDecisions(
      pinnedNode.value,
      (bundle.value?.decisions ?? []) as unknown as StrategyDecisionInput[],
    ))
    const explorerGroups = computed(() => {
      const report = bundle.value?.report as unknown as GraphStageReport | undefined
      return report && Array.isArray(report.nodes) ? createExplorerGroups(report.nodes) : []
    })
    const relations = computed(() => ({
      inbound: relationIndex.value.inboundOf(focus.state.value.pinnedNodeId),
      outbound: relationIndex.value.outboundOf(focus.state.value.pinnedNodeId),
    }))

    const showNotice = (message: string) => {
      notice.value = message
      if (noticeTimer)
        clearTimeout(noticeTimer)
      noticeTimer = setTimeout(() => {
        notice.value = undefined
      }, 4000)
    }
    const graphApi = () => physicsGraphRef.value as unknown as PhysicsGraphExposed | undefined

    const onPin = (nodeId: string) => {
      focus.dispatch({ type: 'pin', nodeId })
    }
    const onHover = (payload: HoverPayload | undefined) => {
      hover.value = payload
      if (payload)
        focus.dispatch({ type: 'hover', nodeId: payload.nodeId })
      else
        focus.dispatch({ type: 'clear-hover' })
    }
    const onTooltip = (payload: HoverPayload | undefined) => {
      pinnedTooltip.value = payload
    }
    const onDocumentPointerDown = (event: PointerEvent) => {
      if (!pinnedTooltip.value)
        return
      const target = event.target
      if (target instanceof Element && target.closest('.graph-tooltip'))
        return
      pinnedTooltip.value = undefined
    }
    const onLocate = (nodeId: string) => {
      const graph = semanticGraph.value
      if (!graph || !graph.nodeIndex.has(nodeId)) {
        showNotice('定位目标在当前阶段不存在。')
        return
      }
      focus.dispatch({ type: 'locate', nodeId })
    }
    const onFocusNode = (nodeId: string) => {
      focus.dispatch({ type: 'focus', nodeId })
    }
    const onSaveSettings = (next: GraphPreferences) => {
      prefs.value = next
      saveStoredPreferences(window.localStorage, projectKey.value, next)
      settingsOpen.value = false
    }
    const onFlowControl = (control: { speed: 1 | 2 | 3 | 4 | 5, count: 1 | 2 | 3 | 4 | 5 }) => {
      prefs.value = {
        ...prefs.value,
        animation: {
          ...prefs.value.animation,
          edgeFlowSpeed: control.speed,
          edgeFlowCount: control.count,
        },
      }
      saveStoredPreferences(window.localStorage, projectKey.value, prefs.value)
    }
    const onExportPng = async () => {
      const canvas = graphApi()?.getCanvas()
      if (!canvas) {
        showNotice('当前无法导出 Canvas 截图。')
        return
      }
      const exported = await exportCanvasPng(canvas, `dependency-graph-${stage.value}.png`)
      if (!exported)
        showNotice('PNG 导出失败。')
    }
    const onExportSvg = () => {
      const graph = semanticGraph.value
      if (!graph) {
        showNotice('当前阶段没有可导出的 Graph 数据。')
        return
      }
      const svg = buildSvgSnapshot({ graph, positions: graphApi()?.getPositions() ?? {}, palette: prefs.value.palette })
      downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `dependency-graph-${stage.value}.svg`)
    }
    const toggleFullscreen = async () => {
      if (document.fullscreenElement)
        await document.exitFullscreen()
      else
        await graphCardRef.value?.requestFullscreen?.()
    }

    const loadProjectKey = async () => {
      try {
        const manifest = await bridge.ensureApp().client.manifest() as unknown
        projectKey.value = deriveProjectKey(manifest)
      }
      catch {
        projectKey.value = 'default'
      }
      prefs.value = loadStoredPreferences(window.localStorage, projectKey.value)
    }

    let motionQuery: MediaQueryList | undefined
    const onMotionChange = (event: MediaQueryListEvent) => {
      systemReducedMotion.value = event.matches
    }

    onMounted(() => {
      void refresh()
      void loadProjectKey()
      document.addEventListener('pointerdown', onDocumentPointerDown)
      if (typeof window.matchMedia === 'function') {
        motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
        systemReducedMotion.value = motionQuery.matches
        motionQuery.addEventListener('change', onMotionChange)
      }
    })
    onBeforeUnmount(() => {
      document.removeEventListener('pointerdown', onDocumentPointerDown)
      motionQuery?.removeEventListener('change', onMotionChange)
      if (noticeTimer)
        clearTimeout(noticeTimer)
      if (explorerQueryTimer)
        clearTimeout(explorerQueryTimer)
    })
    watch(explorerQuery, (query) => {
      if (explorerQueryTimer)
        clearTimeout(explorerQueryTimer)
      explorerQueryTimer = setTimeout(() => {
        debouncedExplorerQuery.value = query
        explorerQueryTimer = undefined
      }, 350)
    })
    watch(() => bridge.state.lastLiveAt, () => {
      void refresh()
    })
    watch(() => bridge.state.phase, (phase) => {
      if (phase === 'ready')
        void refresh()
    })

    return () => {
      if (bridge.state.phase !== 'ready') {
        return (
          <div class="analysis-view">
            <div class="placeholder graph-placeholder">
              {error.value ?? '正在连接 Bridge…'}
            </div>
          </div>
        )
      }
      const graphReady = Boolean(semanticGraph.value)
      return (
        <div class="analysis-view">
          <div class="analysis-toolbar">
            <div class="stage-tabs">
              {(['before', 'plan', 'after'] as AnalysisStage[]).map(item => (
                <button
                  key={item}
                  class={stage.value === item ? 'active' : ''}
                  disabled={loading.value}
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
              {visibleNodes.value.length}
              {' '}
              可见节点
            </span>
            <span style="flex:1" />
            <div class="capsule-button-group analysis-toolbar-actions" role="group" aria-label="Graph 操作">
              <button onClick={() => { settingsOpen.value = true }}>页面配置</button>
              <button disabled={!graphReady} onClick={() => onExportSvg()}>导出 SVG</button>
              <button disabled={!graphReady} onClick={() => void onExportPng()}>截图 PNG</button>
              <button onClick={() => void toggleFullscreen()}>全屏</button>
              <button disabled={loading.value} onClick={() => void refresh()}>
                {loading.value ? '刷新中…' : '刷新'}
              </button>
            </div>
          </div>

          {graphReady
            ? (
                <section class="analysis-workspace">
                  <PackageExplorer
                    groups={explorerGroups.value}
                    selected={selectedGroup.value}
                    query={explorerQuery.value}
                    onSelect={(key: string) => {
                      selectedGroup.value = key
                    }}
                    onUpdate:query={(value: string) => { explorerQuery.value = value }}
                  />
                  <div class="graph-card" ref={graphCardRef}>
                    <div class="graph-canvas-wrap">
                      <PhysicsGraph
                        ref={physicsGraphRef}
                        key={prefs.value.physicsPreset}
                        nodes={visibleNodes.value}
                        edges={visibleEdgeList.value}
                        pinnedNodeId={focus.state.value.pinnedNodeId}
                        locatedNodeId={focus.state.value.locatedNodeId}
                        physicsOptions={physicsOptions.value}
                        palette={prefs.value.palette}
                        labelVisibility={prefs.value.labelVisibility}
                        edgeFlowEnabled={animation.value.edgeFlowEnabled}
                        edgeFlowMode={animation.value.edgeFlowMode}
                        edgeFlowSpeed={prefs.value.animation.edgeFlowSpeed}
                        edgeFlowCount={prefs.value.animation.edgeFlowCount}
                        reduceMotion={animation.value.reduceMotion}
                        factory={networkFactory}
                        onPin={onPin}
                        onHover={onHover}
                        onTooltip={onTooltip}
                        onFlowControl={onFlowControl}
                      />
                      <GraphTooltip
                        node={tooltipNode.value}
                        x={activeTooltip.value?.x ?? 0}
                        y={activeTooltip.value?.y ?? 0}
                      />
                    </div>
                    {visibility.value.truncated && (
                      <p class="graph-truncation-note">
                        节点数超过上限，当前按度数展示前
                        {visibility.value.visibleNodeIds.size}
                        个节点；可在页面配置中调高上限。
                      </p>
                    )}
                  </div>
                  <GraphSelectionPanel
                    node={pinnedNode.value}
                    relations={relations.value}
                    allEdges={semanticGraph.value?.edges ?? []}
                    nodeIndex={semanticGraph.value?.nodeIndex ?? new Map()}
                    stage={stage.value}
                    decisions={pinnedDecisions.value}
                    locatedNodeId={focus.state.value.locatedNodeId}
                    focusedNodeId={focus.state.value.focusedNodeId}
                    onSource={(nodeId: string) => void modal.open(nodeId)}
                    onLocate={onLocate}
                    onFocus={onFocusNode}
                  />
                </section>
              )
            : (
                <div class="placeholder graph-placeholder">
                  <strong>{bundle.value?.availableStages.length ? '当前阶段暂无 Graph 数据' : '尚未生成分析报告'}</strong>
                  <span>
                    {bundle.value?.availableStages.length
                      ? `可用阶段：${bundle.value.availableStages.join(' / ')}；请切换阶段或重新运行分析。`
                      : '请先在项目检查页完成一次 baseline / optimized 分析。'}
                  </span>
                  {bundle.value?.diagnostics.map((diagnostic: any, index) => (
                    <small key={index}>{diagnostic?.message ?? String(diagnostic)}</small>
                  ))}
                  <button class="btn secondary" onClick={() => void router.push('/inspect')}>前往项目检查</button>
                </div>
              )}

          <div class="analysis-details">
            <div class="section">
              <h2>
                诊断（
                {(bundle.value?.diagnostics ?? []).length}
                ）
              </h2>
              <DiagnosticsList diagnostics={(bundle.value?.diagnostics ?? []) as DiagnosticRow[]} />
            </div>
          </div>

          <GraphSettingsModal
            open={settingsOpen.value}
            prefs={prefs.value}
            onSave={onSaveSettings}
            onClose={() => { settingsOpen.value = false }}
          />
          {notice.value && <div class="graph-notice" role="status">{notice.value}</div>}
        </div>
      )
    }
  },
})
