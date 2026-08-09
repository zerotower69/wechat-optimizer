import type { PropType } from 'vue'
import type { SizeVisualComparison } from '../lib/size-visuals'
import { computed, defineComponent } from 'vue'
import { formatBytes } from '../lib/format'
import { createSizeVisuals } from '../lib/size-visuals'

export default defineComponent({
  name: 'SizeShareDonut',
  props: {
    comparison: { type: Object as PropType<SizeVisualComparison | null | undefined>, default: null },
  },
  setup(props) {
    const visuals = computed(() => props.comparison ? createSizeVisuals(props.comparison) : undefined)
    const donutBackground = computed(() => {
      const shares = visuals.value?.shares ?? []
      let cursor = 0
      const stops = shares.map((share) => {
        const start = cursor
        cursor += share.percent
        return `${share.color} ${start}% ${cursor}%`
      })
      return stops.length > 0 ? `conic-gradient(${stops.join(',')})` : 'var(--bg-panel-alt)'
    })
    return () => {
      const model = visuals.value
      if (!model || model.shares.length === 0)
        return <div class="chart-empty">暂无优化后体积分布</div>
      return (
        <section class="visual-card share-card">
          <header class="visual-card-head">
            <div>
              <strong>优化后体积占比</strong>
              <span>最终构建产物的包体积分布。</span>
            </div>
            <b>{formatBytes(props.comparison?.optimizedTotalSize)}</b>
          </header>
          <div class="share-content">
            <div class="donut" style={{ background: donutBackground.value }}>
              <div>
                <b>{model.savedPercent >= 0 ? `-${model.savedPercent.toFixed(1)}%` : `+${Math.abs(model.savedPercent).toFixed(1)}%`}</b>
                <span>总体积变化</span>
              </div>
            </div>
            <div class="share-legend">
              {model.shares.map(share => (
                <div key={share.key}>
                  <i style={{ background: share.color }} />
                  <span title={share.label}>{share.label}</span>
                  <code>
                    {share.percent}
                    %
                  </code>
                </div>
              ))}
            </div>
          </div>
        </section>
      )
    }
  },
})
