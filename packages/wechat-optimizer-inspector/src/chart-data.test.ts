import { describe, expect, it } from 'vitest'
import { createPackageSizeChartData, TWO_MEBIBYTES } from './chart-data'

describe('createPackageSizeChartData', () => {
  it('marks a before package above two mebibytes as over-limit red', () => {
    const result = createPackageSizeChartData({
      baselineTotalSize: 3_000_000,
      optimizedTotalSize: 2_000_000,
      totalDelta: -1_000_000,
      baselineFileCount: 10,
      optimizedFileCount: 8,
      packages: [{ root: 'main', baselineSize: 2_097_153, optimizedSize: 1_500_000, delta: -597_153, baselineFileCount: 6, optimizedFileCount: 4 }],
    })

    expect(result.rows).toHaveLength(1)
    expect(result.rows).toEqual([
      {
        packageName: 'main',
        beforeBytes: 2_097_153,
        afterBytes: 1_500_000,
        deltaBytes: -597_153,
        beforeColor: 'red',
        afterColor: 'green',
      },
    ])
  })

  it('marks a before package at two mebibytes as blue', () => {
    const result = createPackageSizeChartData({
      baselineTotalSize: TWO_MEBIBYTES,
      optimizedTotalSize: TWO_MEBIBYTES,
      totalDelta: 0,
      baselineFileCount: 1,
      optimizedFileCount: 1,
      packages: [{ root: 'main', baselineSize: TWO_MEBIBYTES, optimizedSize: TWO_MEBIBYTES, delta: 0, baselineFileCount: 1, optimizedFileCount: 1 }],
    })

    expect(result.rows[0].beforeColor).toBe('blue')
  })

  it('marks an after package that did not decrease as yellow', () => {
    const result = createPackageSizeChartData({
      baselineTotalSize: 100,
      optimizedTotalSize: 120,
      totalDelta: 20,
      baselineFileCount: 1,
      optimizedFileCount: 1,
      packages: [{ root: 'pages-client', baselineSize: 40, optimizedSize: 60, delta: 20, baselineFileCount: 1, optimizedFileCount: 1 }],
    })

    expect(result.rows[0].afterColor).toBe('yellow')
  })

  it('uses two mebibytes as the axis maximum without packages', () => {
    const result = createPackageSizeChartData({
      baselineTotalSize: 0,
      optimizedTotalSize: 0,
      totalDelta: 0,
      baselineFileCount: 0,
      optimizedFileCount: 0,
      packages: [],
    })

    expect(result.axisMaximum).toBe(TWO_MEBIBYTES)
  })

  it('uses the largest before size as the axis maximum for non-empty packages', () => {
    const result = createPackageSizeChartData({
      baselineTotalSize: 3_000_000,
      optimizedTotalSize: 1_000_000,
      totalDelta: -2_000_000,
      baselineFileCount: 2,
      optimizedFileCount: 2,
      packages: [
        { root: 'main', baselineSize: 3_000_000, optimizedSize: 1_000_000, delta: -2_000_000, baselineFileCount: 1, optimizedFileCount: 1 },
        { root: 'pages-client', baselineSize: 2_000_000, optimizedSize: 2_500_000, delta: 500_000, baselineFileCount: 1, optimizedFileCount: 1 },
      ],
    })

    expect(result.axisMaximum).toBe(3_000_000)
  })

  it('uses the largest after size as the axis maximum for non-empty packages', () => {
    const result = createPackageSizeChartData({
      baselineTotalSize: 3_000_000,
      optimizedTotalSize: 4_000_000,
      totalDelta: 1_000_000,
      baselineFileCount: 2,
      optimizedFileCount: 2,
      packages: [
        { root: 'main', baselineSize: 3_000_000, optimizedSize: 1_000_000, delta: -2_000_000, baselineFileCount: 1, optimizedFileCount: 1 },
        { root: 'pages-client', baselineSize: 2_000_000, optimizedSize: 4_000_000, delta: 2_000_000, baselineFileCount: 1, optimizedFileCount: 1 },
      ],
    })

    expect(result.axisMaximum).toBe(4_000_000)
  })

  it('marks an unchanged after package as yellow', () => {
    const result = createPackageSizeChartData({
      baselineTotalSize: 100,
      optimizedTotalSize: 100,
      totalDelta: 0,
      baselineFileCount: 1,
      optimizedFileCount: 1,
      packages: [{ root: 'sub-package', baselineSize: 50, optimizedSize: 50, delta: 0, baselineFileCount: 1, optimizedFileCount: 1 }],
    })

    expect(result.rows[0].afterColor).toBe('yellow')
  })
})
