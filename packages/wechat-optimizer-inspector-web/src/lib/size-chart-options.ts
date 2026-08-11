import type { EChartsCoreOption } from 'echarts/core'
import type { ChartThemeTokens } from './chart-theme'
import type { SizeVisualComparison, SizeVisualRow } from './size-visuals'
import { defaultChartTheme } from './chart-theme'
import { formatBytes, formatDelta } from './format'
import { createSizeVisuals } from './size-visuals'

export type EChartThemeTokens = ChartThemeTokens
export const defaultEChartTheme = defaultChartTheme

export function createSizeImpactOption(comparison: SizeVisualComparison, theme: EChartThemeTokens): EChartsCoreOption {
  const model = createSizeVisuals(comparison)
  const beforeData = model.rows.map(row => ({ value: row.beforeBytes, itemStyle: { color: toneColor(row.beforeTone, theme) } }))
  const afterData = model.rows.map(row => ({ value: row.afterBytes, itemStyle: { color: toneColor(row.afterTone, theme) } }))
  return {
    animationDuration: 500,
    color: [theme.blue, theme.green],
    grid: { top: 42, right: 72, bottom: 34, left: 112, containLabel: false },
    legend: { top: 10, right: 14, textStyle: { color: theme.muted, fontSize: 10 }, data: ['优化前', '优化后'] },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      backgroundColor: theme.tooltip,
      borderColor: theme.grid,
      textStyle: { color: theme.text, fontSize: 11 },
      formatter: (params: unknown) => impactTooltip(params, model.rows),
    },
    xAxis: {
      type: 'value',
      max: model.axisMaximum,
      axisLabel: { color: theme.muted, fontSize: 9, formatter: (value: number) => formatBytes(value) },
      axisLine: { lineStyle: { color: theme.grid } },
      splitLine: { lineStyle: { color: theme.grid, type: 'dashed', opacity: 0.55 } },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: model.rows.map(row => row.label),
      axisLabel: { color: theme.text, fontSize: 10, width: 96, overflow: 'truncate' },
      axisLine: { show: false },
      axisTick: { show: false },
    },
    series: [
      {
        name: '优化前',
        type: 'bar',
        data: beforeData,
        barMaxWidth: 16,
        itemStyle: { borderRadius: [0, 3, 3, 0] },
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { color: theme.red, type: 'dashed', opacity: 0.8 },
          label: { color: theme.red, formatter: '2 MiB', position: 'insideEndTop' },
          data: [{ xAxis: 2 * 1024 * 1024 }],
        },
      },
      {
        name: '优化后',
        type: 'bar',
        data: afterData,
        barMaxWidth: 16,
        itemStyle: { borderRadius: [0, 3, 3, 0] },
      },
    ],
  }
}

export function createSizeShareOption(comparison: SizeVisualComparison, theme: EChartThemeTokens): EChartsCoreOption {
  const model = createSizeVisuals(comparison)
  const savedText = model.savedPercent >= 0 ? `-${model.savedPercent.toFixed(1)}%` : `+${Math.abs(model.savedPercent).toFixed(1)}%`
  return {
    animationDuration: 600,
    title: {
      text: savedText,
      subtext: '总体积变化',
      left: 'center',
      top: '30%',
      textStyle: { color: theme.text, fontSize: 19, fontWeight: 600 },
      subtextStyle: { color: theme.muted, fontSize: 9 },
    },
    tooltip: {
      trigger: 'item',
      backgroundColor: theme.tooltip,
      borderColor: theme.grid,
      textStyle: { color: theme.text, fontSize: 11 },
      formatter: (params: unknown) => shareTooltip(params),
    },
    legend: {
      type: 'scroll',
      bottom: 4,
      left: 8,
      right: 8,
      icon: 'circle',
      itemWidth: 8,
      itemHeight: 8,
      textStyle: { color: theme.muted, fontSize: 10 },
    },
    series: [{
      type: 'pie',
      radius: ['48%', '70%'],
      center: ['50%', '38%'],
      avoidLabelOverlap: true,
      label: { show: false },
      emphasis: { scaleSize: 5 },
      itemStyle: { borderColor: theme.panel, borderWidth: 2, borderRadius: 3 },
      data: model.shares.map(share => ({
        name: share.label,
        value: share.bytes,
        percent: share.percent,
        itemStyle: { color: share.color },
      })),
    }],
  }
}

function toneColor(tone: SizeVisualRow['beforeTone'] | SizeVisualRow['afterTone'], theme: EChartThemeTokens): string {
  return theme[tone]
}

function impactTooltip(params: unknown, rows: SizeVisualRow[]): string {
  if (!Array.isArray(params) || params.length === 0)
    return ''
  const first = params[0] as { dataIndex?: number }
  const row = rows[first.dataIndex ?? -1]
  if (!row)
    return ''
  return `${row.label}<br/>优化前：${formatBytes(row.beforeBytes)}<br/>优化后：${formatBytes(row.afterBytes)}<br/>变化：${formatDelta(row.deltaBytes)}`
}

function shareTooltip(params: unknown): string {
  const item = params as { name?: string, value?: number, percent?: number }
  return `${item.name ?? ''}<br/>${formatBytes(item.value)} · ${item.percent ?? 0}%`
}
