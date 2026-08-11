import { describe, expect, it } from 'vitest'
import { calculatePipelineProgress, interpolateProgressColor } from './pipeline-progress'

describe('pipeline progress', () => {
  it('moves quickly at first, slows over time, and never crosses the next real stage', () => {
    const input = { status: 'running' as const, stageId: 'baseline-build' as const, completedCount: 1, totalStages: 7 }
    const start = calculatePipelineProgress({ ...input, elapsedMs: 0 })
    const early = calculatePipelineProgress({ ...input, elapsedMs: 1_000 })
    const middle = calculatePipelineProgress({ ...input, elapsedMs: 2_000 })
    const late = calculatePipelineProgress({ ...input, elapsedMs: 20_000 })

    expect(start).toBeCloseTo(100 / 7)
    expect(early - start).toBeGreaterThan(middle - early)
    expect(late).toBeLessThan(200 / 7)
    expect(late).toBeGreaterThan(middle)
  })

  it('reserves 100 percent for a fresh published report', () => {
    expect(calculatePipelineProgress({ status: 'running', stageId: 'publish', completedCount: 6, totalStages: 7, elapsedMs: 60_000 })).toBeLessThan(100)
    expect(calculatePipelineProgress({ status: 'fresh', stageId: 'publish', completedCount: 7, totalStages: 7, elapsedMs: 0 })).toBe(100)
  })

  it('changes the progress color from blue to success green', () => {
    expect(interpolateProgressColor(0)).toBe('rgb(59 130 246)')
    expect(interpolateProgressColor(100)).toBe('rgb(34 197 94)')
    expect(interpolateProgressColor(50)).not.toBe(interpolateProgressColor(0))
  })
})
