import type { Diagnostic, DiagnosticInput } from './diagnostics'
import type { AnalysisProject } from './project'
import { createDiagnostics } from './diagnostics'

export type BuildStageId = 'baseline' | 'optimized'

export interface BuildCommand {
  executable: string
  args: readonly string[]
  shell: false
}

export interface BuildStage {
  id: BuildStageId
  command: BuildCommand
  outputDirectory: string
  environment?: Readonly<Record<string, string>>
}

export interface AnalysisPlan {
  adapterId: string
  adapterVersion: string
  projectRoot: string
  stages: readonly [BuildStage, BuildStage]
  settings?: unknown
  metadata?: Readonly<Record<string, unknown>>
}

export interface AnalysisPlanInput extends Omit<AnalysisPlan, 'stages'> {
  stages: readonly BuildStage[]
}

export interface AdapterDetection {
  confidence: number
  reasons: readonly string[]
  diagnostics?: readonly DiagnosticInput[]
}

export interface ProjectAdapter {
  id: string
  version: string
  confidence?: number
  detect?: (project: AnalysisProject) => AdapterDetection
  createPlan: (project: AnalysisProject) => AnalysisPlan
}

export type CustomAdapter = ProjectAdapter

export function defineProjectAdapter<T extends ProjectAdapter>(adapter: T): T {
  if (!adapter.id.trim())
    throw new TypeError('Project adapter id must not be empty.')
  if (!adapter.version.trim())
    throw new TypeError(`Project adapter ${adapter.id} must declare a version.`)
  return adapter
}

export function defineAnalysisPlan(input: AnalysisPlanInput): AnalysisPlan {
  const diagnostics = validateAnalysisPlan(input)
  if (diagnostics.length)
    throw new TypeError(diagnostics.map(diagnostic => diagnostic.message).join(' '))
  const [baseline, optimized] = input.stages
  return { ...input, stages: [baseline, optimized] }
}

export function validateAnalysisPlan(input: unknown): Diagnostic[] {
  const invalid: DiagnosticInput[] = []
  if (!input || typeof input !== 'object') {
    invalid.push({ kind: 'analysis-plan-invalid', level: 'error', message: 'Analysis plan must be an object.' })
    return createDiagnostics(invalid)
  }
  const plan = input as Partial<AnalysisPlanInput>
  if (!Array.isArray(plan.stages) || plan.stages.length !== 2) {
    invalid.push({ kind: 'analysis-plan-invalid', level: 'error', message: 'AnalysisPlan requires exactly baseline and optimized build stages.' })
    return createDiagnostics(invalid)
  }
  const [baseline, optimized] = plan.stages
  if (baseline?.id !== 'baseline' || optimized?.id !== 'optimized')
    invalid.push({ kind: 'analysis-plan-invalid', level: 'error', message: 'AnalysisPlan stages must be ordered as baseline and optimized.' })
  for (const stage of plan.stages) {
    if (!stage || typeof stage !== 'object') {
      invalid.push({ kind: 'analysis-plan-invalid', level: 'error', message: 'Each build stage must be an object.' })
      continue
    }
    if (typeof stage.command?.executable !== 'string' || !stage.command.executable.trim())
      invalid.push({ kind: 'analysis-plan-invalid', level: 'error', message: `Build stage ${stage.id ?? 'unknown'} requires an executable.` })
    if (stage.command?.shell !== false)
      invalid.push({ kind: 'analysis-plan-invalid', level: 'error', message: `Build stage ${stage.id ?? 'unknown'} must disable shell execution.` })
    if (!Array.isArray(stage.command?.args))
      invalid.push({ kind: 'analysis-plan-invalid', level: 'error', message: `Build stage ${stage.id ?? 'unknown'} requires an argument array.` })
  }
  return createDiagnostics(invalid)
}

export function assertValidAnalysisPlan(input: unknown): AnalysisPlan {
  const diagnostics = validateAnalysisPlan(input)
  if (diagnostics.length)
    throw new TypeError(`Invalid analysis plan: ${diagnostics.map(diagnostic => diagnostic.message).join(' ')}`)
  return input as AnalysisPlan
}

export interface ResolvedProjectAdapter {
  adapter?: ProjectAdapter
  source?: 'explicit' | 'custom' | 'builtin'
  candidates: readonly ProjectAdapter[]
  diagnostics: readonly Diagnostic[]
}
