import type { PackageSizeComparison } from './report'

export const TWO_MEBIBYTES = 2 * 1024 * 1024

export type PackageChartColor = 'blue' | 'red' | 'green' | 'yellow'

export interface PackageSizeChartRow {
  packageName: string
  beforeBytes: number
  afterBytes: number
  deltaBytes: number
  beforeColor: Extract<PackageChartColor, 'blue' | 'red'>
  afterColor: Extract<PackageChartColor, 'green' | 'yellow'>
}

export function createPackageSizeChartData(comparison: PackageSizeComparison) {
  const rows: PackageSizeChartRow[] = comparison.packages.map(item => ({
    packageName: item.root,
    beforeBytes: item.baselineSize,
    afterBytes: item.optimizedSize,
    deltaBytes: item.delta,
    beforeColor: item.baselineSize > TWO_MEBIBYTES ? 'red' : 'blue',
    afterColor: item.optimizedSize < item.baselineSize ? 'green' : 'yellow',
  }))

  return {
    rows,
    axisMaximum: Math.max(TWO_MEBIBYTES, ...rows.flatMap(row => [row.beforeBytes, row.afterBytes])),
  }
}
