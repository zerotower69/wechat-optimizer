import type { Diagnostic, DiagnosticInput } from './diagnostics'
import type { AnalysisProject } from './project'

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
  if (input.stages.length !== 2)
    throw new TypeError('AnalysisPlan requires baseline and optimized build stages.')
  const [baseline, optimized] = input.stages
  if (baseline.id !== 'baseline' || optimized.id !== 'optimized')
    throw new TypeError('AnalysisPlan stages must be ordered as baseline and optimized.')
  for (const stage of input.stages) {
    if (!stage.command.executable.trim())
      throw new TypeError(`Build stage ${stage.id} requires an executable.`)
    if (stage.command.shell !== false)
      throw new TypeError(`Build stage ${stage.id} must disable shell execution.`)
    if (!Array.isArray(stage.command.args))
      throw new TypeError(`Build stage ${stage.id} requires an argument array.`)
  }
  return { ...input, stages: [baseline, optimized] }
}

export interface ResolvedProjectAdapter {
  adapter?: ProjectAdapter
  source?: 'explicit' | 'custom' | 'builtin'
  candidates: readonly ProjectAdapter[]
  diagnostics: readonly Diagnostic[]
}
