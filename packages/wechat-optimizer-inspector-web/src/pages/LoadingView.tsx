import { computed, defineComponent, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAnalysis } from '../state/analysis'
import { useBridge } from '../state/bridge'
import { createLoadingViewModel, selectAnalysisLogs } from './loading-view-model'
import { calculatePipelineProgress, interpolateProgressColor } from './pipeline-progress'

export default defineComponent({
  name: 'LoadingView',
  setup() {
    const bridge = useBridge()
    const analysis = useAnalysis(bridge.ensureApp().client)
    const router = useRouter()
    const error = ref('')
    const displayedProgress = ref(0)
    const reduceMotion = ref(false)
    let timer: ReturnType<typeof setInterval> | undefined
    let progressFrame = 0
    let progressStageKey = ''
    let progressStageStartedAt = 0
    let currentTaskId = ''
    let motionQuery: MediaQueryList | undefined
    const view = computed(() => createLoadingViewModel(analysis.state.status, analysis.state.task))
    const visibleLogs = computed(() => selectAnalysisLogs(analysis.state.logs, view.value.showRetry))
    const progressPercent = computed(() => Math.round(displayedProgress.value))
    const progressColor = computed(() => interpolateProgressColor(displayedProgress.value))
    const stopPolling = () => {
      if (timer)
        clearInterval(timer)
      timer = undefined
    }
    const refresh = async () => {
      try {
        const status = await analysis.refresh()
        if (status === 'fresh')
          stopPolling()
        if (status === 'failed')
          error.value = String(analysis.state.task?.result?.error?.message ?? '分析失败。')
      }
      catch (refreshError) { error.value = refreshError instanceof Error ? refreshError.message : '无法读取分析状态。' }
    }
    const updateProgress = (now: number) => {
      const model = view.value
      const activeStage = model.stages.find(stage => stage.state === 'active' || stage.state === 'failed') ?? model.stages[model.stages.length - 1]!
      const taskId = String(analysis.state.task?.taskId ?? '')
      const stageKey = `${taskId}:${activeStage.id}`
      if (stageKey !== progressStageKey) {
        const taskChanged = Boolean(currentTaskId && taskId && currentTaskId !== taskId)
        progressStageKey = stageKey
        progressStageStartedAt = now
        currentTaskId = taskId
        displayedProgress.value = taskChanged ? model.progress : Math.max(displayedProgress.value, model.progress)
      }
      if (model.progress === 100) {
        displayedProgress.value = 100
      }
      else if (reduceMotion.value) {
        displayedProgress.value = model.progress
      }
      else if (!model.showRetry) {
        displayedProgress.value = Math.max(displayedProgress.value, calculatePipelineProgress({
          status: analysis.state.status,
          stageId: activeStage.id,
          completedCount: model.completedCount,
          totalStages: model.stages.length,
          elapsedMs: now - progressStageStartedAt,
        }))
      }
      progressFrame = requestAnimationFrame(updateProgress)
    }
    const onMotionChange = (event: MediaQueryListEvent) => {
      reduceMotion.value = event.matches
    }
    onMounted(() => {
      timer = setInterval(() => void refresh(), 1_000)
      motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
      reduceMotion.value = motionQuery.matches
      motionQuery.addEventListener?.('change', onMotionChange)
      progressFrame = requestAnimationFrame(updateProgress)
      void refresh()
    })
    onUnmounted(() => {
      stopPolling()
      cancelAnimationFrame(progressFrame)
      motionQuery?.removeEventListener?.('change', onMotionChange)
    })
    return () => (
      <div class="loading-page">
        <div class="page-heading">
          <div>
            <span class="eyebrow">ANALYSIS PIPELINE</span>
            <h1>{error.value ? '分析未完成' : view.value.title}</h1>
            <p>{view.value.description}</p>
          </div>
          <button class="btn secondary" onClick={() => void router.push('/inspect')}>返回检查</button>
        </div>
        {error.value && <div class="alert error">{error.value}</div>}
        <section class="pipeline card">
          <div class="pipeline-summary">
            <div>
              <span>当前阶段</span>
              <strong>{view.value.currentLabel}</strong>
            </div>
            <div class="pipeline-summary-progress">
              <span>
                {view.value.completedCount}
                /
                {view.value.stages.length}
              </span>
              <b style={{ color: progressColor.value }}>
                {progressPercent.value}
                %
              </b>
            </div>
          </div>
          <div class="pipeline-progress" role="progressbar" aria-label="分析进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow={progressPercent.value}>
            <div
              class="pipeline-progress-fill"
              style={{ 'width': `${displayedProgress.value}%`, '--pipeline-progress-color': progressColor.value }}
            />
          </div>
          <div class="pipeline-steps">
            {view.value.stages.map((stage, index) => (
              <div class={`pipeline-step ${stage.state}`} key={stage.id}>
                <div class={`pipeline-node ${stage.state}`}>{stage.state === 'complete' ? '✓' : index + 1}</div>
                <b>{stage.label}</b>
                <span>{stage.state === 'active' ? '进行中' : stage.state === 'complete' ? '已完成' : stage.state === 'failed' ? '失败' : '等待'}</span>
              </div>
            ))}
          </div>
        </section>
        <section class="loading-columns">
          <article class="card inspect-card">
            <h2>执行信息</h2>
            <div class="selection-kv">
              <dt>任务</dt>
              <dd class="mono">{analysis.state.task?.taskId ?? '—'}</dd>
              <dt>产物目录</dt>
              <dd class="mono">{analysis.state.task?.result?.outputDirectory ?? '分析完成后生成'}</dd>
              <dt>当前口径</dt>
              <dd>
                <span class={`measurement ${analysis.state.report?.measurement ?? 'unknown'}`}>{analysis.state.report?.measurement ?? 'unknown'}</span>
                （失败时不展示为正式结果）
              </dd>
            </div>
          </article>
          <article class="card inspect-card">
            <h2>实时日志</h2>
            <div class="analysis-logs">
              {visibleLogs.value.length
                ? visibleLogs.value.map((log: any, index) => (
                    <div key={`${index}-${log.at}`}>
                      <time>{log.at ? new Date(log.at).toLocaleTimeString() : '—'}</time>
                      <span>{log.message ?? JSON.stringify(log)}</span>
                    </div>
                  ))
                : <span class="muted">等待 Bridge 日志…</span>}
            </div>
          </article>
        </section>
        <div class="inspect-actions">
          {view.value.showOverview && (
            <button class="btn analysis-overview-action" data-action="view-overview" onClick={() => void router.push('/')}>
              查看总览
            </button>
          )}
          {view.value.showRetry && (
            <button
              class="btn"
              onClick={() => {
                error.value = ''
                void analysis.retry()
              }}
            >
              失败后重试
            </button>
          )}
          <button class="btn secondary" onClick={() => void router.push('/inspect')}>检查设置</button>
        </div>
      </div>
    )
  },
})
