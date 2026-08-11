import type { AnalysisStageView, AnalysisStatus } from '../state/analysis'

export interface PipelineProgressInput {
  status: AnalysisStatus
  stageId: AnalysisStageView['id']
  completedCount: number
  totalStages: number
  elapsedMs: number
}

const STAGE_TIME_CONSTANT: Record<AnalysisStageView['id'], number> = {
  'inspect': 1_800,
  'baseline-build': 6_000,
  'baseline-measure': 3_500,
  'optimized-build': 6_000,
  'optimized-measure': 3_500,
  'merge': 3_000,
  'publish': 2_500,
}

export function calculatePipelineProgress(input: PipelineProgressInput): number {
  if (input.status === 'fresh')
    return 100
  const totalStages = Math.max(1, input.totalStages)
  const floor = clamp(input.completedCount / totalStages * 100, 0, 100)
  if (input.status === 'failed')
    return floor
  const segment = 100 / totalStages
  const ceiling = Math.min(99.4, floor + segment * 0.92)
  const elapsed = Math.max(0, input.elapsedMs)
  const eased = 1 - Math.exp(-elapsed / STAGE_TIME_CONSTANT[input.stageId])
  return clamp(floor + (ceiling - floor) * eased, floor, ceiling)
}

export function interpolateProgressColor(progress: number): string {
  const ratio = clamp(progress, 0, 100) / 100
  const blue = [59, 130, 246]
  const green = [34, 197, 94]
  const channels = blue.map((value, index) => Math.round(value + (green[index] - value) * ratio))
  return `rgb(${channels.join(' ')})`
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value))
}
