import type { HomeDashboard } from '@kaitow/wechat-optimizer-inspector/client'
import { loadHomeDashboard } from '@kaitow/wechat-optimizer-inspector/client'
import { defineComponent, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import BudgetTable from '../components/BudgetTable'
import BuildSettingsPanel from '../components/BuildSettingsPanel'
import SizeImpactChart from '../components/SizeImpactChart'
import SizeShareDonut from '../components/SizeShareDonut'
import { formatBytes, formatDelta, formatPercent } from '../lib/format'
import { useBridge } from '../state/bridge'

const STAGE_LABELS: Record<string, string> = {
  before: '优化前',
  plan: '规划',
  after: '优化后',
}

export default defineComponent({
  name: 'HomeView',
  setup() {
    const bridge = useBridge()
    const dashboard = ref<HomeDashboard>()
    const error = ref<string>()
    const loading = ref(false)

    const refresh = async () => {
      if (bridge.state.phase !== 'ready')
        return
      loading.value = true
      error.value = undefined
      try {
        dashboard.value = await loadHomeDashboard(bridge.ensureApp().client)
      }
      catch (refreshError) {
        error.value = refreshError instanceof Error ? refreshError.message : '加载总览数据失败。'
      }
      finally {
        loading.value = false
      }
    }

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
      if (!dashboard.value)
        return <div class="placeholder">{loading.value ? '加载中…' : '暂无数据'}</div>

      const { manifest, summary, config, decisions, health } = dashboard.value
      const configSnapshot = config as typeof config & { budgets?: { totalBytes?: number, warningBytes?: number, growthPercent?: number, packageBytes?: Record<string, number> } }
      const stages = summary?.stages ?? {}
      const availableStages = summary?.availableStages ?? []

      const comparison = summary?.sizeComparison
      const totalPercent = comparison?.baselineTotalSize
        ? (comparison.totalDelta / comparison.baselineTotalSize) * 100
        : undefined

      return (
        <div class="overview-page">
          <section class="overview-hero">
            <div>
              <span class="eyebrow">
                BUILD OVERVIEW ·
                {availableStages.join(' / ') || 'NO REPORT'}
              </span>
              <h1>{manifest.project?.name ?? '未命名项目'}</h1>
              <p>聚焦包体积、策略结果和 Bridge 状态；完整依赖 Graph 在分析页按需加载。</p>
            </div>
            <div class="overview-actions">
              <button class="btn secondary" disabled={loading.value} onClick={() => void refresh()}>{loading.value ? '刷新中…' : '刷新数据'}</button>
              <RouterLink class="primary-link" to="/analysis">打开 Graph 分析 →</RouterLink>
            </div>
          </section>

          <section class="metric-strip">
            <article>
              <span>优化前</span>
              <b>{formatBytes(comparison?.baselineTotalSize)}</b>
              <small>微信构建产物</small>
            </article>
            <article>
              <span>优化后</span>
              <b>{formatBytes(comparison?.optimizedTotalSize)}</b>
              <small>{formatDelta(comparison?.totalDelta)}</small>
            </article>
            <article>
              <span>总体变化</span>
              <b class={comparison && comparison.totalDelta <= 0 ? 'delta-down' : 'delta-up'}>{formatPercent(totalPercent)}</b>
              <small>相对优化前</small>
            </article>
            <article>
              <span>策略命中</span>
              <b>{decisions.applied}</b>
              <small>
                {decisions.conflict}
                {' '}
                冲突 ·
                {' '}
                {decisions.skipped}
                {' '}
                fallback
              </small>
            </article>
          </section>

          <section class="overview-visuals">
            <SizeImpactChart comparison={comparison} />
            <SizeShareDonut comparison={comparison} />
          </section>

          <section class="overview-meta-grid">
            <BuildSettingsPanel />
            <article class="meta-panel">
              <div class="panel-heading">
                <strong>analysis.budgets</strong>
                <small>{configSnapshot?.source ?? 'default'}</small>
              </div>
              <BudgetTable comparison={comparison} budgets={configSnapshot?.budgets} measurement="official" />
            </article>
          </section>

          <section class="overview-meta-grid">
            <article class="meta-panel">
              <div class="panel-heading">
                <strong>项目与配置</strong>
                <small>{manifest.project?.version ?? '-'}</small>
              </div>
              <dl class="selection-kv">
                <dt>包管理器</dt>
                <dd>{manifest.packageManager ?? '-'}</dd>
                <dt>主包</dt>
                <dd>{manifest.packages?.main?.name ?? '-'}</dd>
                <dt>分包数量</dt>
                <dd>{manifest.packages?.subpackages?.length ?? 0}</dd>
                <dt>配置来源</dt>
                <dd class="mono">{config?.source ?? '内置默认'}</dd>
              </dl>
            </article>
            <article class="meta-panel">
              <div class="panel-heading">
                <strong>报告阶段</strong>
                <small>
                  {availableStages.length}
                  {' '}
                  / 3
                </small>
              </div>
              <div class="stage-list">
                {availableStages.map(item => (
                  <div key={item}>
                    <i />
                    <b>{STAGE_LABELS[item] ?? item}</b>
                    <span>
                      {stages[item]?.nodes ?? 0}
                      {' '}
                      模块 ·
                      {' '}
                      {stages[item]?.links ?? 0}
                      {' '}
                      关系
                    </span>
                  </div>
                ))}
                {availableStages.length === 0 && <span class="muted">暂无阶段报告</span>}
              </div>
            </article>
            <article class="meta-panel">
              <div class="panel-heading">
                <strong>Bridge</strong>
                <small>
                  v
                  {health.protocolVersion}
                </small>
              </div>
              <dl class="selection-kv">
                <dt>服务</dt>
                <dd class="mono">{health.service}</dd>
                <dt>授权</dt>
                <dd>{health.authorization?.status ?? '-'}</dd>
                <dt>能力</dt>
                <dd>{Object.entries(health.capabilities ?? {}).filter(([, enabled]) => enabled).map(([name]) => name).join(' / ') || '-'}</dd>
                <dt>配置诊断</dt>
                <dd>
                  {config?.diagnostics.length ?? 0}
                  {' '}
                  条
                </dd>
              </dl>
            </article>
          </section>
        </div>
      )
    }
  },
})
