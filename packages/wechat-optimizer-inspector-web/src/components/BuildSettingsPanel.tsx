import type { Ref } from 'vue'
import { defineComponent, onMounted, ref } from 'vue'
import { useBridge } from '../state/bridge'

interface StageForm {
  executable: string
  args: string
  outputDirectory: string
}

interface NodeRuntimeForm {
  requestedVersion?: string
  resolvedVersion?: string
  source?: string
  nvmDirectory?: string
  nvmInstalled?: boolean
  installedVersions?: string[]
  status?: 'ready' | 'missing-nvm' | 'missing-version'
}

const emptyStage = (): StageForm => ({ executable: '', args: '', outputDirectory: '' })

export default defineComponent({
  name: 'BuildSettingsPanel',
  setup() {
    const bridge = useBridge()
    const baseline = ref<StageForm>(emptyStage())
    const optimized = ref<StageForm>(emptyStage())
    const adapter = ref('')
    const confidence = ref<number>()
    const reasons = ref<string[]>([])
    const source = ref('default')
    const totalBudget = ref('')
    const warningBudget = ref('')
    const growthBudget = ref('')
    const allowMutations = ref(false)
    const allowGitMutations = ref(false)
    const loaded = ref(false)
    const error = ref('')
    const saved = ref(false)
    const nodeRuntime = ref<NodeRuntimeForm>({})
    const nodeVersion = ref('')
    const nodeBusy = ref(false)
    const nodeMessage = ref('')

    const readSettings = async () => {
      try {
        const [inspection, config] = await Promise.all([bridge.inspectProject(), bridge.configSnapshot()])
        nodeRuntime.value = (inspection.nodeRuntime ?? {}) as NodeRuntimeForm
        nodeVersion.value = nodeRuntime.value.requestedVersion ?? nodeRuntime.value.resolvedVersion ?? ''
        const plan = inspection.plan as { stages?: Array<{ command?: { executable?: string, args?: string[] }, outputDirectory?: string }> } | undefined
        const stages = plan?.stages ?? []
        const readStage = (stage: Ref<StageForm>, value: typeof stages[number] | undefined) => {
          stage.value.executable = value?.command?.executable ?? ''
          stage.value.args = value?.command?.args?.join(' ') ?? ''
          stage.value.outputDirectory = value?.outputDirectory ?? ''
        }
        readStage(baseline, stages[0])
        readStage(optimized, stages[1])
        const detected = inspection.adapter as { id?: string, confidence?: number, detection?: { confidence?: number, reasons?: string[] } } | undefined
        adapter.value = String(detected?.id ?? inspection.adapterId ?? '自动检测')
        confidence.value = detected?.confidence ?? detected?.detection?.confidence
        reasons.value = detected?.detection?.reasons ?? (inspection.detectionDiagnostics as string[] | undefined) ?? []
        const inspectionConfig = inspection.config as { source?: string } | undefined
        source.value = String(config.source ?? inspectionConfig?.source ?? 'default')
        const analysis = config.config && typeof config.config === 'object' ? (config.config as { analysis?: { build?: { budgets?: Record<string, unknown> } }, mcp?: Record<string, unknown> }) : config as { analysis?: { build?: { budgets?: Record<string, unknown> } }, mcp?: Record<string, unknown> }
        const budgets = analysis.analysis?.build?.budgets ?? {}
        totalBudget.value = budgets.totalBytes == null ? '' : String(budgets.totalBytes)
        warningBudget.value = budgets.warningBytes == null ? '' : String(budgets.warningBytes)
        growthBudget.value = budgets.growthPercent == null ? '' : String(budgets.growthPercent)
        allowMutations.value = analysis.mcp?.allowMutations === true
        allowGitMutations.value = analysis.mcp?.allowGitMutations === true
        loaded.value = true
      }
      catch (loadError) {
        error.value = loadError instanceof Error ? loadError.message : '加载构建设置失败。'
      }
    }

    const reset = () => {
      void readSettings()
      saved.value = false
    }

    const save = () => {
      saved.value = true
    }

    const prepareNode = async () => {
      nodeBusy.value = true
      nodeMessage.value = ''
      error.value = ''
      try {
        const runtime = await bridge.ensureApp().client.configureNodeRuntime(nodeVersion.value, true) as NodeRuntimeForm
        nodeRuntime.value = runtime
        nodeVersion.value = runtime.requestedVersion ?? runtime.resolvedVersion ?? nodeVersion.value
        nodeMessage.value = `Node ${runtime.resolvedVersion ?? nodeVersion.value} 已就绪，并写入 .nvmrc。`
      }
      catch (runtimeError) {
        error.value = runtimeError instanceof Error ? runtimeError.message : 'Node 运行时准备失败。'
      }
      finally {
        nodeBusy.value = false
      }
    }

    onMounted(() => {
      void readSettings()
    })

    return () => (
      <section class="card build-settings-panel">
        <div class="panel-heading">
          <strong>构建设置与预算</strong>
          <small>{source.value}</small>
        </div>
        {error.value && <div class="alert error">{error.value}</div>}
        {!loaded.value && !error.value && <div class="placeholder">读取项目检测结果…</div>}
        {loaded.value && (
          <>
            <div class="settings-detection">
              <b>{adapter.value}</b>
              <span>
                confidence
                {confidence.value == null ? '-' : `${Math.round(confidence.value * 100)}%`}
              </span>
              <small>{reasons.value.join(' · ') || '无候选依据'}</small>
            </div>
            <fieldset class="node-runtime-settings">
              <legend>Node 运行时（NVM）</legend>
              <div class="node-runtime-summary">
                <span class={`status-chip ${nodeRuntime.value.status === 'ready' ? 'fresh' : 'failed'}`}>
                  {nodeRuntime.value.status === 'ready' ? '可用' : nodeRuntime.value.status === 'missing-nvm' ? '未安装 NVM' : '缺少版本'}
                </span>
                <span>
                  NVM：
                  {nodeRuntime.value.nvmInstalled ? nodeRuntime.value.nvmDirectory : '未检测到'}
                </span>
                <span>
                  来源：
                  {nodeRuntime.value.source ?? '自动识别'}
                </span>
                <span>
                  当前：
                  {nodeRuntime.value.resolvedVersion ?? '—'}
                </span>
              </div>
              <label>
                构建 Node 版本
                <input
                  list="installed-node-versions"
                  value={nodeVersion.value}
                  placeholder="例如 14 或 14.21.3"
                  onInput={(event) => { nodeVersion.value = (event.target as HTMLInputElement).value }}
                />
                <datalist id="installed-node-versions">
                  {(nodeRuntime.value.installedVersions ?? []).map(version => <option value={version} key={version} />)}
                </datalist>
              </label>
              <small class="field-source">自动读取 .nvmrc、.node-version、package.json engines.node；缺少版本时通过 NVM 下载。</small>
              {nodeRuntime.value.status === 'missing-nvm' && <div class="alert warning">未检测到 NVM。首页会阻止构建分析，请先安装 NVM 后重新检测。</div>}
              <div class="settings-actions">
                <button class="btn" disabled={nodeBusy.value || !nodeVersion.value.trim() || !nodeRuntime.value.nvmInstalled} onClick={() => void prepareNode()}>
                  {nodeBusy.value ? '准备 Node…' : '安装并使用此版本'}
                </button>
                {nodeMessage.value && <span class="muted">{nodeMessage.value}</span>}
              </div>
            </fieldset>
            <div class="settings-grid">
              {([['baseline', baseline, 'baseline'], ['optimized', optimized, 'optimized']] as const).map(([label, stage, key]) => (
                <fieldset key={key}>
                  <legend>{label === 'baseline' ? '优化前 / baseline' : '优化后 / optimized'}</legend>
                  <label>
                    程序
                    <input value={stage.value.executable} onInput={(event) => { stage.value.executable = (event.target as HTMLInputElement).value }} />
                  </label>
                  <label>
                    参数
                    <input value={stage.value.args} onInput={(event) => { stage.value.args = (event.target as HTMLInputElement).value }} />
                  </label>
                  <label>
                    微信输出目录
                    <input value={stage.value.outputDirectory} onInput={(event) => { stage.value.outputDirectory = (event.target as HTMLInputElement).value }} />
                  </label>
                  <small class="field-source">
                    来源：
                    {source.value === 'default' ? 'default' : 'detected / config'}
                  </small>
                </fieldset>
              ))}
              <fieldset>
                <legend>analysis.budgets</legend>
                <label>
                  总包硬限制（bytes）
                  <input inputmode="numeric" value={totalBudget.value} onInput={(event) => { totalBudget.value = (event.target as HTMLInputElement).value }} />
                </label>
                <label>
                  总包警告阈值（bytes）
                  <input inputmode="numeric" value={warningBudget.value} onInput={(event) => { warningBudget.value = (event.target as HTMLInputElement).value }} />
                </label>
                <label>
                  增长硬限制（%）
                  <input inputmode="decimal" value={growthBudget.value} onInput={(event) => { growthBudget.value = (event.target as HTMLInputElement).value }} />
                </label>
                <small class="field-source">比较结果以 official / estimated 标记，不混淆测量口径。</small>
              </fieldset>
              <fieldset>
                <legend>mcp mutation flags</legend>
                <label class="checkbox">
                  <input type="checkbox" checked={allowMutations.value} onChange={(event) => { allowMutations.value = (event.target as HTMLInputElement).checked }} />
                  允许配置 mutation
                </label>
                <label class="checkbox">
                  <input type="checkbox" checked={allowGitMutations.value} disabled={!allowMutations.value} onChange={(event) => { allowGitMutations.value = (event.target as HTMLInputElement).checked }} />
                  允许 Git mutation
                </label>
                <small class="field-source">Git mutation 必须同时开启 allowMutations。</small>
              </fieldset>
            </div>
            <div class="settings-actions">
              <button class="btn secondary" onClick={reset}>恢复默认</button>
              <button class="btn" onClick={save}>保存本次覆盖</button>
              {saved.value && <span class="muted">已保存到当前页面，不会自动写入 package.json</span>}
            </div>
          </>
        )}
      </section>
    )
  },
})
