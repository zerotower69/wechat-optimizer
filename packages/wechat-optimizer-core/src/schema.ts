import type { BuildCommand } from './adapter'

export interface AnalysisBudgets {
  totalBytes?: number
  growthPercent?: number
  packageBytes?: Readonly<Record<string, number>>
}

export interface BuildSettings {
  baseline: BuildCommand
  optimized: BuildCommand
  budgets?: AnalysisBudgets
}

export type AnalysisOptionStage = 'immediate' | 'next-build' | 'bridge-restart' | 'baseline-build' | 'optimized-build'

export interface AnalysisOption<T = unknown> {
  key: string
  label: string
  description: string
  purpose: string
  applicableProjects: readonly string[]
  defaultValue: T
  stage: AnalysisOptionStage
  conflicts: readonly string[]
  sideEffects: readonly string[]
  risks: readonly string[]
  examples: readonly T[]
  effectiveStage?: AnalysisOptionStage
}

export function defineBuildSettings<T extends BuildSettings>(settings: T): T {
  validateBuildCommand(settings.baseline, 'baseline')
  validateBuildCommand(settings.optimized, 'optimized')
  return settings
}

export function defineAnalysisOption<T>(option: AnalysisOption<T>): AnalysisOption<T> {
  return option
}

function validateBuildCommand(command: BuildCommand, stage: string): void {
  if (!command.executable.trim())
    throw new TypeError(`${stage} build settings require an executable.`)
  if (command.shell !== false)
    throw new TypeError(`${stage} build settings must disable shell execution.`)
  if (!Array.isArray(command.args))
    throw new TypeError(`${stage} build settings require an argument array.`)
}
