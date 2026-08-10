import type { PropType } from 'vue'
import { defineComponent } from 'vue'
import { budgetTone, summarizeBudgetStatus } from '../lib/budgets'
import { formatBytes, formatPercent } from '../lib/format'

export default defineComponent({
  name: 'BudgetTable',
  props: {
    comparison: { type: Object as PropType<{ baselineTotalSize: number, optimizedTotalSize: number, packages: Array<{ root: string, optimizedSize: number, changePercent?: number }> } | null | undefined>, default: null },
    budgets: { type: Object as PropType<{ totalBytes?: number, warningBytes?: number, growthPercent?: number, packageBytes?: Record<string, number> } | null | undefined>, default: null },
    measurement: { type: String as PropType<'official' | 'estimated'>, default: 'official' },
  },
  setup(props) {
    return () => {
      if (!props.comparison || !props.budgets)
        return <div class="placeholder">暂无预算配置</div>
      const total = props.budgets.totalBytes === undefined ? undefined : props.comparison.optimizedTotalSize > props.budgets.totalBytes ? 'failed' : props.budgets.warningBytes !== undefined && props.comparison.optimizedTotalSize > props.budgets.warningBytes ? 'warning' : 'passed'
      const growth = props.budgets.growthPercent === undefined ? undefined : ((props.comparison.optimizedTotalSize - props.comparison.baselineTotalSize) / props.comparison.baselineTotalSize) * 100
      const growthStatus = growth === undefined ? undefined : growth > props.budgets.growthPercent! ? 'failed' : 'passed'
      const summary = total ? summarizeBudgetStatus({ status: total, measurement: props.measurement }) : undefined
      return (
        <div class="budget-table">
          <div class="budget-summary">
            <strong>预算结论</strong>
            {summary && <span class={`status-chip ${budgetTone(total!)}`}>{summary.label}</span>}
            <span class="measurement">{props.measurement}</span>
          </div>
          <table class="data">
            <thead>
              <tr>
                <th>指标</th>
                <th class="num">实际</th>
                <th class="num">限制</th>
                <th>状态</th>
              </tr>
            </thead>
            <tbody>
              {total && (
                <tr>
                  <td>总包</td>
                  <td class="num">{formatBytes(props.comparison.optimizedTotalSize)}</td>
                  <td class="num">{formatBytes(props.budgets.totalBytes)}</td>
                  <td><span class={`status-chip ${budgetTone(total)}`}>{total}</span></td>
                </tr>
              )}
              {growthStatus && (
                <tr>
                  <td>总包增长</td>
                  <td class="num">{formatPercent(growth)}</td>
                  <td class="num">{formatPercent(props.budgets.growthPercent)}</td>
                  <td><span class={`status-chip ${budgetTone(growthStatus)}`}>{growthStatus}</span></td>
                </tr>
              )}
              {Object.entries(props.budgets.packageBytes ?? {}).map(([name, limit]) => {
                const actual = props.comparison!.packages.find(item => item.root === name)?.optimizedSize ?? 0
                const status = actual > limit ? 'failed' : 'passed'
                return (
                  <tr key={name}>
                    <td>{name || '(主包)'}</td>
                    <td class="num">{formatBytes(actual)}</td>
                    <td class="num">{formatBytes(limit)}</td>
                    <td><span class={`status-chip ${budgetTone(status)}`}>{status}</span></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )
    }
  },
})
