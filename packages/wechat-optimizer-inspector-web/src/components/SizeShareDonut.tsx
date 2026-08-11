import type { PropType } from 'vue'
import type { SizeVisualComparison } from '../lib/size-visuals'
import type { EChartOptionFactory } from './ThemedEChart'
import { ChartPie } from '@lucide/vue'
import { computed, defineComponent } from 'vue'
import { formatBytes } from '../lib/format'
import { createSizeShareOption } from '../lib/size-chart-options'
import { createSizeVisuals } from '../lib/size-visuals'
import ThemedEChart from './ThemedEChart'

export default defineComponent({
  name: 'SizeShareDonut',
  props: {
    comparison: { type: Object as PropType<SizeVisualComparison | null | undefined>, default: null },
  },
  setup(props) {
    const visuals = computed(() => props.comparison ? createSizeVisuals(props.comparison) : undefined)
    const optionFactory = computed<EChartOptionFactory | undefined>(() => {
      const comparison = props.comparison
      return comparison ? theme => createSizeShareOption(comparison, theme) : undefined
    })
    return () => {
      const model = visuals.value
      const createOption = optionFactory.value
      if (!model || model.shares.length === 0 || !createOption)
        return <div class="chart-empty">暂无优化后体积分布</div>
      return (
        <section class="visual-card share-card">
          <header class="visual-card-head">
            <div class="chart-heading">
              <span class="chart-heading-icon"><ChartPie size={15} aria-hidden="true" /></span>
              <div class="chart-heading-copy">
                <strong>优化后体积占比</strong>
                <span>最终构建产物的包体积分布。</span>
              </div>
            </div>
            <b>{formatBytes(props.comparison?.optimizedTotalSize)}</b>
          </header>
          <ThemedEChart optionFactory={createOption} filename="wechat-package-size-share.png" ariaLabel="微信优化后包体积环形图" />
        </section>
      )
    }
  },
})
