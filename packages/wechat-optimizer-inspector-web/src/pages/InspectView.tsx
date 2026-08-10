import { defineComponent, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import DiagnosticsList from '../components/DiagnosticsList'
import { useAnalysis } from '../state/analysis'
import { useBridge } from '../state/bridge'

export default defineComponent({
  name: 'InspectView',
  setup() {
    const bridge = useBridge()
    const analysis = useAnalysis(bridge.ensureApp().client)
    const router = useRouter()
    const busy = ref(false)
    const error = ref('')

    const scan = async () => {
      busy.value = true
      error.value = ''
      try {
        await analysis.inspect()
        await analysis.refresh()
      }
      catch (scanError) {
        error.value = scanError instanceof Error ? scanError.message : '检查项目失败。'
      }
      finally { busy.value = false }
    }
    const start = async () => {
      busy.value = true
      error.value = ''
      try {
        await analysis.run()
        await router.push('/loading')
      }
      catch (runError) {
        error.value = runError instanceof Error ? runError.message : '无法启动分析。'
      }
      finally { busy.value = false }
    }
    onMounted(() => {
      if (!analysis.state.inspection)
        void scan()
    })

    return () => {
      const inspection = analysis.state.inspection ?? {}
      const project = inspection.project as Record<string, any> | undefined
      const adapter = inspection.adapter as Record<string, any> | undefined
      const diagnostics = (inspection.diagnostics ?? inspection.detectionDiagnostics ?? []) as any[]
      const preview = inspection.preview as Record<string, any> | undefined
      return (
        <div class="inspect-page">
          <div class="page-heading">
            <div>
              <span class="eyebrow">INSPECTION GATE</span>
              <h1>开始一次可追溯分析</h1>
              <p>先确认项目检测结果，再执行基线与优化版双构建。</p>
            </div>
            <button class="btn secondary" disabled={busy.value} onClick={() => void scan()}>{busy.value ? '扫描中…' : '重新扫描'}</button>
          </div>
          {error.value && <div class="alert error">{error.value}</div>}
          <section class="inspect-grid">
            <article class="card inspect-card">
              <h2>项目与适配器</h2>
              <div class="selection-kv">
                <dt>项目</dt>
                <dd>{project?.name ?? inspection.projectName ?? '检测中…'}</dd>
                <dt>版本</dt>
                <dd>{project?.version ?? '—'}</dd>
                <dt>适配器</dt>
                <dd class="mono">{adapter?.id ?? inspection.adapterId ?? '自动检测中…'}</dd>
                <dt>来源</dt>
                <dd>{inspection.adapterSource ?? adapter?.source ?? 'auto'}</dd>
              </div>
              <div class="candidate-list">
                <strong>候选依据</strong>
                {(inspection.candidates ?? inspection.adapterCandidates ?? []).map((candidate: any) => (
                  <div key={String(candidate.id ?? candidate.name)}>
                    <span>{candidate.name ?? candidate.id}</span>
                    <b>{candidate.reason ?? candidate.confidence ?? '候选'}</b>
                  </div>
                ))}
              </div>
            </article>
            <article class="card inspect-card">
              <h2>Bridge 与产物预览</h2>
              <div class="selection-kv">
                <dt>连接</dt>
                <dd>{bridge.state.connection}</dd>
                <dt>当前缓存</dt>
                <dd><span class={`status-chip ${analysis.state.status}`}>{analysis.state.status}</span></dd>
                <dt>统计口径</dt>
                <dd>
                  <span class="measurement estimated">estimated</span>
                  {' '}
                  · 非正式 preview
                </dd>
                <dt>输出目录</dt>
                <dd class="mono">{preview?.directory ?? inspection.outputDirectory ?? '尚未生成'}</dd>
              </div>
              <div class="preview-metrics">
                <div>
                  <b>{preview?.size ?? '—'}</b>
                  <span>总大小</span>
                </div>
                <div>
                  <b>{preview?.fileCount ?? '—'}</b>
                  <span>文件数</span>
                </div>
                <div>
                  <b>{preview?.packages ?? '—'}</b>
                  <span>分包</span>
                </div>
              </div>
            </article>
          </section>
          <section class="card inspect-card">
            <h2>配置来源</h2>
            <p class="muted">
              {inspection.config?.source ?? 'default'}
              {' '}
              · 当前页面只展示有效配置，不会自动修改项目文件。
            </p>
            <pre class="config-preview">{JSON.stringify(inspection.plan ?? inspection.config ?? {}, null, 2)}</pre>
          </section>
          {diagnostics.length > 0 && (
            <section class="card inspect-card">
              <h2>
                诊断（
                {diagnostics.length}
                ）
              </h2>
              <DiagnosticsList diagnostics={diagnostics} />
            </section>
          )}
          <div class="inspect-actions">
            <button class="btn" disabled={busy.value || !analysis.state.inspection} onClick={() => void start()}>确认配置并分析</button>
            <button class="btn secondary" disabled={analysis.state.status !== 'fresh'} onClick={() => void router.push('/analysis')}>查看结果</button>
          </div>
        </div>
      )
    }
  },
})
