const TWO_MEBIBYTES = 2 * 1024 * 1024

export interface SizeVisualComparison {
  baselineTotalSize: number
  optimizedTotalSize: number
  totalDelta: number
  packages: Array<{
    root: string
    baselineSize: number
    optimizedSize: number
    delta: number
    changePercent?: number
  }>
}

export interface SizeVisualRow {
  key: string
  label: string
  beforeBytes: number
  afterBytes: number
  deltaBytes: number
  beforePercent: number
  afterPercent: number
  beforeTone: 'blue' | 'red'
  afterTone: 'green' | 'yellow'
}

export interface SizeShare {
  key: string
  label: string
  bytes: number
  percent: number
  color: string
}

const SHARE_COLORS = ['#5aa7ff', '#4bd28a', '#d7a84d', '#8b7cf6', '#8b9aae', '#ec7d91']

/** 创建与视觉原型一致的体积柱状图和环图数据。 */
export function createSizeVisuals(comparison: SizeVisualComparison) {
  const axisMaximum = Math.max(TWO_MEBIBYTES, ...comparison.packages.flatMap(item => [item.baselineSize, item.optimizedSize]))
  const rows: SizeVisualRow[] = comparison.packages.map(item => ({
    key: item.root || 'main',
    label: item.root || '主包',
    beforeBytes: item.baselineSize,
    afterBytes: item.optimizedSize,
    deltaBytes: item.delta,
    beforePercent: toPercent(item.baselineSize, axisMaximum),
    afterPercent: toPercent(item.optimizedSize, axisMaximum),
    beforeTone: item.baselineSize > TWO_MEBIBYTES ? 'red' : 'blue',
    afterTone: item.optimizedSize < item.baselineSize ? 'green' : 'yellow',
  }))
  const total = Math.max(0, comparison.optimizedTotalSize)
  const shares: SizeShare[] = comparison.packages
    .filter(item => item.optimizedSize > 0)
    .map((item, index) => ({
      key: item.root || 'main',
      label: item.root || '主包',
      bytes: item.optimizedSize,
      percent: total > 0 ? Math.round((item.optimizedSize / total) * 100) : 0,
      color: SHARE_COLORS[index % SHARE_COLORS.length],
    }))
  if (shares.length > 0) {
    const roundedTotal = shares.reduce((sum, share) => sum + share.percent, 0)
    const largestShare = shares.reduce((largest, share) => share.bytes > largest.bytes ? share : largest)
    largestShare.percent += 100 - roundedTotal
  }
  const savedPercent = comparison.baselineTotalSize > 0
    ? ((comparison.baselineTotalSize - comparison.optimizedTotalSize) / comparison.baselineTotalSize) * 100
    : 0
  return { rows, shares, axisMaximum, savedPercent }
}

function toPercent(value: number, maximum: number): number {
  return maximum > 0 ? Math.min(100, Math.max(0, (value / maximum) * 100)) : 0
}
