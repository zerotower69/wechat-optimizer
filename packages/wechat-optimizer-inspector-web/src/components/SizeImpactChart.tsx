import type { PropType } from 'vue'
import type { SizeVisualComparison } from '../lib/size-visuals'
import type { EChartOptionFactory } from './ThemedEChart'
import { ChartNoAxesColumn } from '@lucide/vue'
import { computed, defineComponent } from 'vue'
import { createSizeImpactOption } from '../lib/size-chart-options'
import { createSizeVisuals } from '../lib/size-visuals'
import ThemedEChart from './ThemedEChart'

export default defineComponent({
  name: 'SizeImpactChart',
  props: {
    comparison: { type: Object as PropType<SizeVisualComparison | null | undefined>, default: null },
  },
  setup(props) {
    const visuals = computed(() => props.comparison ? createSizeVisuals(props.comparison) : undefined)
    const optionFactory = computed<EChartOptionFactory | undefined>(() => {
      const comparison = props.comparison
      return comparison ? theme => createSizeImpactOption(comparison, theme) : undefined
    })
    return () => {
      const model = visuals.value
      const createOption = optionFactory.value
      if (!model || model.rows.length === 0 || !createOption)
        return <div class="chart-empty">暂无微信包体积对比数据</div>
      return (
        <section class="visual-card impact-chart-card">
          <header class="visual-card-head">
            <div class="chart-heading">
              <span class="chart-heading-icon"><ChartNoAxesColumn size={15} aria-hidden="true" /></span>
              <div class="chart-heading-copy">
                <strong>优化前 → 优化后</strong>
                <span>红色表示超过 2 MiB，绿色表示体积下降。</span>
              </div>
            </div>
            <div class="chart-key" aria-label="图例">
              <span>
                <i class="tone-normal" />
                正常
              </span>
              <span>
                <i class="tone-limit" />
                超限
              </span>
              <span>
                <i class="tone-reduced" />
                减少
              </span>
              <span>
                <i class="tone-increased" />
                持平或增加
              </span>
            </div>
          </header>
          <ThemedEChart optionFactory={createOption} filename="wechat-package-size-comparison.png" ariaLabel="微信包优化前后体积柱状图" />
        </section>
      )
    }
  },
})
