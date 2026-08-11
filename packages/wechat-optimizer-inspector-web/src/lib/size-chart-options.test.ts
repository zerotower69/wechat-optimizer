import { describe, expect, it } from 'vitest'
import { createSizeImpactOption, createSizeShareOption, defaultEChartTheme } from './size-chart-options'

const comparison = {
  baselineTotalSize: 3_200_000,
  optimizedTotalSize: 2_000_000,
  totalDelta: -1_200_000,
  packages: [
    { root: '', baselineSize: 2_200_000, optimizedSize: 1_400_000, delta: -800_000 },
    { root: 'pages-client', baselineSize: 1_000_000, optimizedSize: 600_000, delta: -400_000 },
  ],
}

describe('size chart options', () => {
  it('creates a paired bar series with the 2 MiB limit marker', () => {
    const option = createSizeImpactOption(comparison, defaultEChartTheme)
    expect(option.series).toHaveLength(2)
    expect(option.yAxis).toMatchObject({ data: ['主包', 'pages-client'] })
    expect(option.series?.[0]).toMatchObject({ name: '优化前', type: 'bar' })
    expect(option.series?.[1]).toMatchObject({ name: '优化后', type: 'bar' })
    expect(option.series?.[0]).toHaveProperty('markLine.data.0.xAxis', 2 * 1024 * 1024)
  })

  it('creates a donut series with package shares and center summary', () => {
    const option = createSizeShareOption(comparison, defaultEChartTheme)
    expect(option.series?.[0]).toMatchObject({ type: 'pie', radius: ['48%', '70%'] })
    expect(option.series?.[0]).toHaveProperty('data.0.name', '主包')
    expect(option.title).toMatchObject({ text: '-37.5%', subtext: '总体积变化' })
  })
})
