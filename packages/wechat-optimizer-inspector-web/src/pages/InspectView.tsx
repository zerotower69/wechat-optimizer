import { defineComponent, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import ArtifactPreviewMetrics from '../components/ArtifactPreviewMetrics'
import DiagnosticsList from '../components/DiagnosticsList'
import { useAnalysis } from '../state/analysis'
import { useBridge } from '../state/bridge'
import { createArtifactPreviewView, createInspectionViewModel, createNodeRuntimeView } from './inspect-view-model'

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
      const runtime = createNodeRuntimeView(analysis.state.inspection?.nodeRuntime as Record<string, any> | undefined)
      if (runtime.blocked) {
        error.value = runtime.message ?? 'Node 运行时不可用。'
        return
      }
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
      const view = createInspectionViewModel(inspection)
      const diagnostics = (inspection.diagnostics ?? inspection.detectionDiagnostics ?? []) as any[]
      const preview = inspection.preview as Record<string, any> | undefined
      const previewView = createArtifactPreviewView(preview)
      const nodeRuntime = createNodeRuntimeView(inspection.nodeRuntime as Record<string, any> | undefined)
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
                <dd>{view.projectName ?? (busy.value ? '检测中…' : '未识别')}</dd>
                <dt>版本</dt>
                <dd>{view.projectVersion ?? '—'}</dd>
                <dt>适配器</dt>
                <dd class="mono">{view.adapterId ?? (busy.value ? '自动检测中…' : '未识别')}</dd>
                <dt>来源</dt>
                <dd>{view.adapterSource ?? 'auto'}</dd>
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
                <dd class="mono">{preview?.directory ?? view.outputDirectory ?? '尚未生成'}</dd>
                <dt>构建 Node</dt>
                <dd>
                  <span class={`status-chip ${nodeRuntime.blocked ? 'failed' : 'fresh'}`}>{nodeRuntime.version}</span>
                  {' '}
                  {nodeRuntime.blocked ? '不可用' : 'NVM 可用'}
                </dd>
              </div>
              <ArtifactPreviewMetrics preview={previewView} />
            </article>
          </section>
          <section class="card inspect-card">
            <h2>配置来源</h2>
            <p class="config-source-path mono">{view.configPath ?? '未找到配置文件'}</p>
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
