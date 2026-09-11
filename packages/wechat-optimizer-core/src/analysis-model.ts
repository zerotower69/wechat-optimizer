import path from 'node:path'
import process from 'node:process'

export type AnalysisMode = 'analyze' | 'optimize'
export type AnalysisMeasurement = 'measured' | 'preview' | 'estimated'
export type RecommendationStatus = 'suggested' | 'accepted' | 'rejected' | 'skipped'
export type UnresolvedReason = 'virtual-module-payload-invalid' | 'source-file-missing' | 'unsupported-module-id' | 'external-module' | 'dynamic-reference' | 'alias-not-resolved' | 'easycom-unresolved' | 'ambiguous-match' | 'not-in-report' | 'unknown'

export interface SourceGraphNode {
  readonly id: string
  readonly kind: string
  readonly name: string
  readonly scope: 'main' | 'subpackage' | 'node-modules' | 'external' | 'unknown'
  readonly source?: string
  readonly packageName?: string
  readonly unresolvedReason?: UnresolvedReason
  readonly unresolvedMessage?: string
  readonly metadata?: Readonly<Record<string, unknown>>
}

export interface SourceGraphRelation {
  readonly id: string
  readonly kind: string
  readonly sourceId: string
  readonly targetId: string
  readonly dynamic?: boolean
  readonly crossesPackageBoundary?: boolean
  readonly unresolvedReason?: UnresolvedReason
  readonly unresolvedMessage?: string
  readonly metadata?: Readonly<Record<string, unknown>>
}

export interface SourceDependencyGraph {
  readonly schemaVersion: 1
  readonly stage: 'before' | 'plan' | 'after'
  readonly nodes: readonly SourceGraphNode[]
  readonly relations: readonly SourceGraphRelation[]
  readonly fingerprint: string
  readonly diagnostics: readonly unknown[]
  readonly placements?: Readonly<Record<string, unknown>>
}

export interface SourceRevision {
  readonly id: string
  readonly root: string
  readonly fingerprint: string
  readonly gitCommit?: string
  readonly changedFiles?: readonly string[]
}

export interface BuildImpactPackage {
  readonly root: string
  readonly baselineSize: number
  readonly optimizedSize: number
  readonly delta: number
  readonly changePercent?: number
  readonly baselineFileCount: number
  readonly optimizedFileCount: number
}

export interface BuildImpactSnapshot {
  readonly measurement: AnalysisMeasurement
  readonly baselineTotalSize: number
  readonly optimizedTotalSize?: number
  readonly totalDelta?: number
  readonly baselineFileCount: number
  readonly optimizedFileCount?: number
  readonly packages: readonly BuildImpactPackage[]
  readonly artifactDirectory?: string
  readonly diagnostics: readonly unknown[]
}

export interface SourceRecommendation {
  readonly id: string
  readonly kind: string
  readonly status: RecommendationStatus
  readonly sourceFiles: readonly string[]
  readonly message: string
  readonly action?: string
  readonly expectedImpact?: Readonly<Record<string, unknown>>
  readonly actualImpact?: Readonly<Record<string, unknown>>
}

export interface OptimizerPluginOptions {
  readonly mode?: AnalysisMode
  readonly outputDir?: string
  readonly emitArtifacts?: boolean
  readonly failOnConflict?: boolean
}

export interface ResolvedOptimizerPluginOptions {
  readonly mode: AnalysisMode
  readonly outputDir: string
  readonly emitArtifacts: boolean
  readonly failOnConflict: boolean
}

export interface OptimizerPluginEnvironment {
  readonly WECHAT_OPTIMIZER_MODE?: string
  readonly WECHAT_OPTIMIZER_OUTPUT_DIR?: string
  readonly WECHAT_OPTIMIZER_EMIT_ARTIFACTS?: string
  readonly WECHAT_OPTIMIZER_FAIL_ON_CONFLICT?: string
}

const DEFAULT_OPTIONS: ResolvedOptimizerPluginOptions = {
  mode: 'analyze',
  outputDir: 'mini-program-optimizer',
  emitArtifacts: false,
  failOnConflict: false,
}

export function resolveOptimizerPluginOptions(
  options: OptimizerPluginOptions = {},
  environment: OptimizerPluginEnvironment = process.env,
  context = process.cwd(),
): ResolvedOptimizerPluginOptions {
  const mode = parseMode(environment.WECHAT_OPTIMIZER_MODE ?? options.mode ?? DEFAULT_OPTIONS.mode)
  const outputDir = environment.WECHAT_OPTIMIZER_OUTPUT_DIR ?? options.outputDir ?? DEFAULT_OPTIONS.outputDir
  if (!outputDir.trim())
    throw new TypeError('Optimizer outputDir must not be empty.')

  return {
    mode,
    outputDir: path.resolve(context, outputDir),
    emitArtifacts: parseBoolean(environment.WECHAT_OPTIMIZER_EMIT_ARTIFACTS ?? options.emitArtifacts ?? DEFAULT_OPTIONS.emitArtifacts, 'WECHAT_OPTIMIZER_EMIT_ARTIFACTS'),
    failOnConflict: parseBoolean(environment.WECHAT_OPTIMIZER_FAIL_ON_CONFLICT ?? options.failOnConflict ?? DEFAULT_OPTIONS.failOnConflict, 'WECHAT_OPTIMIZER_FAIL_ON_CONFLICT'),
  }
}

function parseMode(value: string): AnalysisMode {
  if (value === 'analyze' || value === 'optimize')
    return value
  throw new TypeError(`WECHAT_OPTIMIZER_MODE must be analyze or optimize, received: ${value}`)
}

function parseBoolean(value: unknown, name: string): boolean {
  if (typeof value === 'boolean')
    return value
  if (value === 'true')
    return true
  if (value === 'false')
    return false
  throw new TypeError(`${name} must be true or false, received: ${String(value)}`)
}
