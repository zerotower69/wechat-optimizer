import type { BridgeClient } from './bridge-client'

export type AnalysisStage = 'before' | 'plan' | 'after'

export interface AnalysisStageBundle {
  stage: AnalysisStage
  report?: Record<string, unknown>
  decisions: Array<Record<string, unknown>>
  diagnostics: unknown[]
  availableStages: AnalysisStage[]
}

export async function loadAnalysisBundle(client: BridgeClient, stage: AnalysisStage): Promise<AnalysisStageBundle> {
  const summary = await client.summary() as { stages?: Partial<Record<AnalysisStage, unknown>> | AnalysisStage[] }
  const knownStages: AnalysisStage[] = ['before', 'plan', 'after']
  const rawStages = summary.stages
  const availableStages = Array.isArray(rawStages)
    ? knownStages.filter(stage => rawStages.includes(stage))
    : knownStages.filter(stage => typeof rawStages === 'object' && rawStages !== null && stage in rawStages)
  let report: Record<string, unknown> | undefined
  try {
    report = await client.stage(stage) as Record<string, unknown>
  }
  catch {
    report = undefined
  }
  const [decisions, diagnostics] = await Promise.all([
    client.decisions().then(value => (value as { decisions?: Array<Record<string, unknown>> }).decisions ?? []).catch(() => [] as Array<Record<string, unknown>>),
    client.diagnostics().then(value => (Array.isArray(value) ? value : [])).catch(() => [] as unknown[]),
  ])
  return { stage, report, decisions, diagnostics, availableStages }
}
