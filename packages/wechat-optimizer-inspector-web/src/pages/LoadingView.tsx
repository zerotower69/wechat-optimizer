import { computed, defineComponent, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ANALYSIS_STAGES, useAnalysis } from '../state/analysis'
import { useBridge } from '../state/bridge'

const STATE_TO_NODE: Record<string, string> = { 'detect': 'inspect', 'validate': 'inspect', 'build:baseline': 'baseline-build', 'measure:baseline': 'baseline-measure', 'build:optimized': 'optimized-build', 'measure:optimized': 'optimized-measure', 'merge:graph': 'merge', 'publish': 'publish' }

export default defineComponent({
  name: 'LoadingView',
  setup() {
    const bridge = useBridge()
    const analysis = useAnalysis(bridge.ensureApp().client)
    const router = useRouter()
    const error = ref('')
    let timer: ReturnType<typeof setInterval> | undefined
    const currentIndex = computed(() => {
      const current = analysis.state.task?.states?.at(-1)
      return Math.max(0, ANALYSIS_STAGES.findIndex(stage => stage.id === STATE_TO_NODE[current]))
    })
    const stages = computed(() => ANALYSIS_STAGES.map((stage, index) => ({ ...stage, state: analysis.state.task?.status === 'failed' && index === currentIndex.value ? 'failed' : index < currentIndex.value || analysis.state.task?.status === 'succeeded' ? 'complete' : index === currentIndex.value ? 'active' : 'pending' })))
    const refresh = async () => {
      try {
        const status = await analysis.refresh()
        if (status === 'fresh')
          await router.push(analysis.state.originalTarget || '/')
        if (status === 'failed')
          error.value = String(analysis.state.task?.result?.error?.message ?? '分析失败。')
      }
      catch (refreshError) { error.value = refreshError instanceof Error ? refreshError.message : '无法读取分析状态。' }
    }
    onMounted(() => {
      void refresh()
      timer = setInterval(() => void refresh(), 1_000)
    })
    onUnmounted(() => {
      if (timer)
        clearInterval(timer)
    })
    return () => (
      <div class="loading-page">
        <div class="page-heading">
          <div>
            <span class="eyebrow">ANALYSIS PIPELINE</span>
            <h1>{error.value ? '分析未完成' : '正在生成分析报告'}</h1>
            <p>每个节点代表一次可验证的流水线阶段，estimated 只表示估算，不替代官方统计。</p>
          </div>
          <button class="btn secondary" onClick={() => void router.push('/inspect')}>返回检查</button>
        </div>
        {error.value && <div class="alert error">{error.value}</div>}
        <section class="pipeline card">
          {stages.value.map((stage, index) => (
            <div class="pipeline-stage" key={stage.id}>
              <div class={`pipeline-node ${stage.state}`}>{index + 1}</div>
              {index < stages.value.length - 1 && <div class={`pipeline-track ${stage.state === 'complete' ? 'complete' : stage.state === 'active' ? 'active' : ''}`} />}
            </div>
          ))}
        </section>
        <section class="pipeline-labels">
          {stages.value.map(stage => (
            <div key={stage.id}>
              <b>{stage.label}</b>
              <span>{stage.state === 'active' ? '进行中' : stage.state === 'complete' ? '已完成' : stage.state === 'failed' ? '失败' : '等待'}</span>
            </div>
          ))}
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
              {analysis.state.logs.length
                ? analysis.state.logs.slice(-8).map((log: any, index) => (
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
          <button
            class="btn"
            disabled={analysis.state.status !== 'failed'}
            onClick={() => {
              error.value = ''
              void analysis.retry()
            }}
          >
            失败后重试
          </button>
          <button class="btn secondary" onClick={() => void router.push('/inspect')}>检查设置</button>
        </div>
      </div>
    )
  },
})
