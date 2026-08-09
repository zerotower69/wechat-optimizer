import { describe, expect, it } from 'vitest'
import { createSizeVisuals } from './size-visuals'

describe('createSizeVisuals', () => {
  it('creates prototype-compatible bar colors and optimized shares', () => {
    const model = createSizeVisuals({
      baselineTotalSize: 3_200_000,
      optimizedTotalSize: 2_000_000,
      totalDelta: -1_200_000,
      packages: [
        { root: '', baselineSize: 2_200_000, optimizedSize: 1_400_000, delta: -800_000 },
        { root: 'pages-client', baselineSize: 1_000_000, optimizedSize: 600_000, delta: -400_000 },
      ],
    })
    expect(model.rows[0]).toMatchObject({ key: 'main', beforeTone: 'red', afterTone: 'green' })
    expect(model.rows[1]).toMatchObject({ key: 'pages-client', beforeTone: 'blue', afterTone: 'green' })
    expect(model.shares.map(share => share.percent)).toEqual([70, 30])
    expect(model.savedPercent).toBeCloseTo(37.5)
  })

  it('uses a yellow after bar when a package does not shrink', () => {
    const model = createSizeVisuals({
      baselineTotalSize: 100,
      optimizedTotalSize: 120,
      totalDelta: 20,
      packages: [{ root: 'pages-client', baselineSize: 100, optimizedSize: 120, delta: 20 }],
    })
    expect(model.rows[0].afterTone).toBe('yellow')
    expect(model.savedPercent).toBe(-20)
  })

  it('keeps rounded donut shares at exactly one hundred percent', () => {
    const model = createSizeVisuals({
      baselineTotalSize: 3,
      optimizedTotalSize: 3,
      totalDelta: 0,
      packages: [
        { root: '', baselineSize: 1, optimizedSize: 1, delta: 0 },
        { root: 'pages-a', baselineSize: 1, optimizedSize: 1, delta: 0 },
        { root: 'pages-b', baselineSize: 1, optimizedSize: 1, delta: 0 },
      ],
    })
    expect(model.shares.reduce((total, share) => total + share.percent, 0)).toBe(100)
  })
})
