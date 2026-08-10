import type { BuildCommand } from './adapter'

export interface AnalysisBudgets {
  totalBytes?: number
  warningBytes?: number
  growthPercent?: number
  packageBytes?: Readonly<Record<string, number>>
  packageWarningBytes?: Readonly<Record<string, number>>
}

export interface McpMutationSettings {
  allowMutations: boolean
  allowGitMutations: boolean
}

export interface BuildSettings {
  baseline: BuildSettingCommand
  optimized: BuildSettingCommand
  budgets?: AnalysisBudgets
  mcp?: McpMutationSettings
}

export interface BuildSettingCommand extends BuildCommand {
  outputDirectory?: string
  cwd?: string
  environment?: Readonly<Record<string, string>>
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
  validateBudgets(settings.budgets)
  if (settings.mcp) {
    if (typeof settings.mcp.allowMutations !== 'boolean' || typeof settings.mcp.allowGitMutations !== 'boolean')
      throw new TypeError('MCP mutation settings must use boolean flags.')
    if (settings.mcp.allowGitMutations && !settings.mcp.allowMutations)
      throw new TypeError('MCP Git mutations require MCP mutations to be enabled.')
  }
  return settings
}

export function defineAnalysisOption<T>(option: AnalysisOption<T>): AnalysisOption<T> {
  return option
}

function validateBuildCommand(command: BuildSettingCommand, stage: string): void {
  if (!command.executable.trim())
    throw new TypeError(`${stage} build settings require an executable.`)
  if (command.shell !== false)
    throw new TypeError(`${stage} build settings must disable shell execution.`)
  if (!Array.isArray(command.args))
    throw new TypeError(`${stage} build settings require an argument array.`)
  if (command.outputDirectory !== undefined && (!command.outputDirectory.trim() || pathIsAbsolute(command.outputDirectory)))
    throw new TypeError(`${stage} build settings require a relative output directory.`)
}

function pathIsAbsolute(value: string): boolean {
  return value.startsWith('/') || /^[A-Z]:[\\/]/i.test(value)
}

function validateBudgets(budgets?: AnalysisBudgets): void {
  if (!budgets)
    return
  for (const [key, value] of Object.entries(budgets)) {
    if (key === 'packageBytes' || key === 'packageWarningBytes') {
      if (!value || typeof value !== 'object' || Object.values(value).some(item => !isNonNegativeFiniteNumber(item)))
        throw new TypeError(`${key} must contain non-negative finite byte limits.`)
    }
    else if (value !== undefined && !isNonNegativeFiniteNumber(value)) {
      throw new TypeError(`${key} must be a non-negative finite number.`)
    }
  }
  if (budgets.warningBytes !== undefined && budgets.totalBytes !== undefined && budgets.warningBytes > budgets.totalBytes)
    throw new TypeError('Budget warningBytes must not exceed totalBytes.')
}

function isNonNegativeFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

export type BudgetStatus = 'passed' | 'warning' | 'failed'

export interface BudgetCheck {
  actual: number
  limit: number
  warning?: number
  status: BudgetStatus
}

export interface PackageBudgetCheck extends BudgetCheck {
  name: string
}

export interface AnalysisBudgetComparison {
  status: BudgetStatus
  total?: BudgetCheck
  growth?: BudgetCheck
  packages: PackageBudgetCheck[]
}

export interface AnalysisBudgetMeasurement {
  baselineTotalBytes?: number
  optimizedTotalBytes: number
  packages?: Readonly<Record<string, number>>
}

export function compareAnalysisBudgets(budgets: AnalysisBudgets | undefined, measurement: AnalysisBudgetMeasurement): AnalysisBudgetComparison {
  if (!budgets)
    return { status: 'passed', packages: [] }
  const checks: Array<BudgetCheck | undefined> = []
  const total = budgets.totalBytes === undefined
    ? undefined
    : createBudgetCheck(measurement.optimizedTotalBytes, budgets.totalBytes, budgets.warningBytes)
  const growthValue = measurement.baselineTotalBytes && measurement.baselineTotalBytes > 0
    ? ((measurement.optimizedTotalBytes - measurement.baselineTotalBytes) / measurement.baselineTotalBytes) * 100
    : undefined
  const growth = budgets.growthPercent === undefined || growthValue === undefined
    ? undefined
    : createBudgetCheck(growthValue, budgets.growthPercent)
  const packages = Object.entries(budgets.packageBytes ?? {}).sort(([left], [right]) => left.localeCompare(right)).map(([name, limit]) => createBudgetCheck(measurement.packages?.[name] ?? 0, limit, budgets.packageWarningBytes?.[name], name)) as PackageBudgetCheck[]
  checks.push(total, growth, ...packages)
  return { status: checks.some(check => check?.status === 'failed') ? 'failed' : checks.some(check => check?.status === 'warning') ? 'warning' : 'passed', total, growth, packages }
}

function createBudgetCheck(actual: number, limit: number, warning?: number, name?: string): BudgetCheck | PackageBudgetCheck {
  const status = actual > limit ? 'failed' : warning !== undefined && actual > warning ? 'warning' : 'passed'
  return name === undefined
    ? { actual, limit, status, ...(warning === undefined ? {} : { warning }) }
    : { name, actual, limit, status, ...(warning === undefined ? {} : { warning }) }
}
