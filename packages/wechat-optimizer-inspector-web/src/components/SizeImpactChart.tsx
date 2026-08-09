import type { PropType } from 'vue'
import type { SizeVisualComparison } from '../lib/size-visuals'
import { computed, defineComponent } from 'vue'
import { formatBytes, formatDelta } from '../lib/format'
import { createSizeVisuals } from '../lib/size-visuals'

export default defineComponent({
  name: 'SizeImpactChart',
  props: {
    comparison: { type: Object as PropType<SizeVisualComparison | null | undefined>, default: null },
  },
  setup(props) {
    const visuals = computed(() => props.comparison ? createSizeVisuals(props.comparison) : undefined)
    return () => {
      const model = visuals.value
      if (!model || model.rows.length === 0)
        return <div class="chart-empty">暂无微信包体积对比数据</div>
      return (
        <section class="visual-card impact-chart-card">
          <header class="visual-card-head">
            <div>
              <strong>优化前 → 优化后</strong>
              <span>红色表示超过 2 MiB，绿色表示体积下降。</span>
            </div>
            <div class="chart-key" aria-label="图例">
              <span>
                <i class="blue" />
                正常
              </span>
              <span>
                <i class="red" />
                超限
              </span>
              <span>
                <i class="green" />
                减少
              </span>
              <span>
                <i class="yellow" />
                持平或增加
              </span>
            </div>
          </header>
          <div class="impact-rows">
            {model.rows.map(row => (
              <div class="impact-row" key={row.key}>
                <code title={row.label}>{row.label}</code>
                <div class="impact-pair">
                  <div class="impact-track">
                    <i class={`impact-fill ${row.beforeTone}`} style={{ width: `${row.beforePercent}%` }} />
                    <span style={{ left: `${Math.min(88, row.beforePercent)}%` }}>{formatBytes(row.beforeBytes)}</span>
                  </div>
                  <div class="impact-track">
                    <i class={`impact-fill ${row.afterTone}`} style={{ width: `${row.afterPercent}%` }} />
                    <span style={{ left: `${Math.min(88, row.afterPercent)}%` }}>{formatBytes(row.afterBytes)}</span>
                  </div>
                </div>
                <b class={row.deltaBytes <= 0 ? 'delta-down' : 'delta-up'}>{formatDelta(row.deltaBytes)}</b>
              </div>
            ))}
          </div>
        </section>
      )
    }
  },
})
