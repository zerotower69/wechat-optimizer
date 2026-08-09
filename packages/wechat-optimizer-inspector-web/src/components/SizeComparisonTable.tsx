import type { PropType } from 'vue'
import { defineComponent } from 'vue'
import { formatBytes, formatDelta, formatPercent } from '../lib/format'

export interface SizePackageRow {
  root: string
  baselineSize: number
  optimizedSize: number
  delta: number
  changePercent?: number
}

export interface SizeComparison {
  baselineTotalSize: number
  optimizedTotalSize: number
  totalDelta: number
  packages: SizePackageRow[]
}

export default defineComponent({
  name: 'SizeComparisonTable',
  props: {
    comparison: { type: Object as PropType<SizeComparison | null | undefined>, default: null },
  },
  setup(props) {
    return () => {
      const comparison = props.comparison
      if (!comparison || comparison.packages.length === 0) {
        return <div class="placeholder" style="padding:24px">暂无体积对比数据</div>
      }
      const maxDelta = Math.max(1, ...comparison.packages.map(item => Math.abs(item.delta)))
      return (
        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr>
                <th>分包</th>
                <th class="num">优化前</th>
                <th class="num">优化后</th>
                <th class="num">变化</th>
                <th class="num">百分比</th>
                <th style="width:160px">对比</th>
              </tr>
            </thead>
            <tbody>
              {comparison.packages.map(item => (
                <tr key={item.root}>
                  <td class="mono">{item.root || '(主包)'}</td>
                  <td class="num">{formatBytes(item.baselineSize)}</td>
                  <td class="num">{formatBytes(item.optimizedSize)}</td>
                  <td class={`num ${item.delta < 0 ? 'delta-down' : item.delta > 0 ? 'delta-up' : 'delta-flat'}`}>
                    {formatDelta(item.delta)}
                  </td>
                  <td class="num">{formatPercent(item.changePercent)}</td>
                  <td>
                    <div class="bar-track">
                      <div
                        class={`bar-fill ${item.delta < 0 ? 'down' : 'up'}`}
                        style={{ width: `${Math.min(100, (Math.abs(item.delta) / maxDelta) * 100)}%` }}
                      />
                    </div>
                  </td>
                </tr>
              ))}
              <tr>
                <td><strong>合计</strong></td>
                <td class="num"><strong>{formatBytes(comparison.baselineTotalSize)}</strong></td>
                <td class="num"><strong>{formatBytes(comparison.optimizedTotalSize)}</strong></td>
                <td class={`num ${comparison.totalDelta < 0 ? 'delta-down' : comparison.totalDelta > 0 ? 'delta-up' : 'delta-flat'}`}>
                  <strong>{formatDelta(comparison.totalDelta)}</strong>
                </td>
                <td colspan={2} />
              </tr>
            </tbody>
          </table>
        </div>
      )
    }
  },
})
