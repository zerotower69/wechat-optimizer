import type { BuildImpactSnapshot, SourceDependencyGraph, SourceRecommendation, SourceRevision } from './analysis-model'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

export const optimizerReportFilenames = {
  before: 'dependency-graph.before.json',
  plan: 'dependency-graph.plan.json',
  after: 'dependency-graph.after.json',
  decisions: 'strategy-decisions.json',
  wechatBefore: 'wechat-size.before.json',
  wechatAfter: 'wechat-size.after.json',
  artifact: 'dependency-graph.artifact.json',
  provenance: 'dependency-provenance.json',
  source: 'dependency-graph.source.json',
} as const

export const optimizerReportCacheDirectory = 'node_modules/.cache/zero-wechat-optimizer'
export type ReportStage = keyof Pick<typeof optimizerReportFilenames, 'before' | 'plan' | 'after'>
export type OptimizerReportStage = ReportStage

export interface OptimizerGraphReport {
  schemaVersion?: number
  stage?: OptimizerReportStage
  nodes?: unknown[]
  links?: unknown[]
  diagnostics?: unknown[]
  placements?: Record<string, unknown>
}

export interface WechatSizeAnalysis {
  measurement?: 'official' | 'estimated'
  stage?: 'before' | 'after'
  appid?: string
  appidSource?: string
  projectDir?: string
  projectDirSource?: string
  artifactDir?: string
  outputDir?: string
  diagnostics?: unknown[]
  totals?: { size?: number, fileCount?: number }
  packages?: Array<{ root?: string, size?: number, fileCount?: number }>
}

export interface OptimizerReports {
  source?: OptimizerGraphReport
  reportDir: string
  before?: OptimizerGraphReport
  plan?: OptimizerGraphReport
  after?: OptimizerGraphReport
  decisions: unknown[]
  wechatBefore?: WechatSizeAnalysis
  wechatAfter?: WechatSizeAnalysis
  artifact?: OptimizerGraphReport & { fingerprint?: string }
  provenance?: {
    schemaVersion?: number
    graphRef?: string
    fingerprint?: string
    relations?: unknown[]
    coverage?: Record<string, unknown>
  }
}

export interface ProjectReportStage {
  stage: ReportStage
  nodes: unknown[]
  links: unknown[]
  diagnostics: unknown[]
  summary: { nodes: number, links: number, placements: number, diagnostics: number }
}

export interface ProjectReports {
  reportDir: string
  stages: Partial<Record<ReportStage, ProjectReportStage>>
  decisions: unknown[]
  raw: OptimizerReports
}

export interface OptimizerReportSummary {
  reportDir: string
  stages: Partial<Record<OptimizerReportStage, {
    nodes: number
    links: number
    placements: number
    diagnostics: number
  }>>
  decisions: number
}

export interface PackageSizeComparisonItem {
  root: string
  baselineSize: number
  optimizedSize: number
  delta: number
  changePercent?: number
  baselineFileCount: number
  optimizedFileCount: number
}

export interface PackageSizeComparison {
  measurement: 'official' | 'estimated'
  baselineTotalSize: number
  optimizedTotalSize: number
  totalDelta: number
  baselineFileCount: number
  optimizedFileCount: number
  total: { baselineSize: number, optimizedSize: number, delta: number, changePercent?: number }
  main?: PackageSizeComparisonItem
  subpackages: PackageSizeComparisonItem[]
  packages: PackageSizeComparisonItem[]
}

export interface CompleteAnalysisReport {
  schemaVersion: 2
  generatedAt: string
  projectDir: string
  adapter: Record<string, unknown>
  buildEnvironment: Record<string, unknown>
  fingerprint: Record<string, unknown>
  effectiveConfig: { source: string, files: string[] }
  before: WechatSizeAnalysis
  after: WechatSizeAnalysis
  graph: {
    nodes: unknown[]
    links: unknown[]
    coverage: { linkedNodes: number, totalNodes: number, ratio: number }
  }
  decisions: unknown[]
  diagnostics: unknown[]
  measurement: 'official' | 'estimated'
  comparison: PackageSizeComparison
  sourceGraph?: SourceDependencyGraph
  sourceRevision?: SourceRevision
  sourceRecommendations?: readonly SourceRecommendation[]
  buildImpact?: BuildImpactSnapshot
}

export interface CompleteAnalysisReportInput {
  projectDir: string
  adapter: Record<string, unknown>
  buildEnvironment: Record<string, unknown>
  fingerprint: Record<string, unknown>
  effectiveConfig: { source: string, files: string[] }
  before: WechatSizeAnalysis
  after: WechatSizeAnalysis
  graph: { nodes?: unknown[], links?: unknown[] }
  decisions: unknown[]
  diagnostics: unknown[]
  sourceGraph?: SourceDependencyGraph
  sourceRevision?: SourceRevision
  sourceRecommendations?: readonly SourceRecommendation[]
  buildImpact?: BuildImpactSnapshot
}

export function loadOptimizerReports(root = process.cwd()): OptimizerReports {
  const reportDir = resolveReportDirectory(root)
  return {
    reportDir,
    source: readJsonIfExists<OptimizerGraphReport>(path.join(reportDir, optimizerReportFilenames.source)),
    before: readJsonIfExists<OptimizerGraphReport>(path.join(reportDir, optimizerReportFilenames.before)),
    plan: readJsonIfExists<OptimizerGraphReport>(path.join(reportDir, optimizerReportFilenames.plan)),
    after: readJsonIfExists<OptimizerGraphReport>(path.join(reportDir, optimizerReportFilenames.after)),
    decisions: readArrayIfExists(path.join(reportDir, optimizerReportFilenames.decisions)),
    wechatBefore: readJsonIfExists<WechatSizeAnalysis>(path.join(reportDir, optimizerReportFilenames.wechatBefore)),
    wechatAfter: readJsonIfExists<WechatSizeAnalysis>(path.join(reportDir, optimizerReportFilenames.wechatAfter)),
    artifact: readJsonIfExists<OptimizerReports['artifact']>(path.join(reportDir, optimizerReportFilenames.artifact)),
    provenance: readJsonIfExists<NonNullable<OptimizerReports['provenance']>>(path.join(reportDir, optimizerReportFilenames.provenance)),
  }
}

export const loadOptimizationReport = loadOptimizerReports

export function loadProjectReports(root = process.cwd()): ProjectReports {
  const raw = loadOptimizerReports(root)
  const stages = Object.fromEntries((['before', 'plan', 'after'] as const).flatMap((stage) => {
    const report = raw[stage]
    if (!report)
      return []
    const nodes = asArray(report.nodes)
    const links = asArray(report.links)
    const diagnostics = asArray(report.diagnostics)
    return [[stage, {
      stage,
      nodes,
      links,
      diagnostics,
      summary: {
        nodes: nodes.length,
        links: links.length,
        placements: Object.keys(report.placements ?? {}).length,
        diagnostics: diagnostics.length,
      },
    }]]
  })) as ProjectReports['stages']
  return { reportDir: toRelativeReportDirectory(), stages, decisions: raw.decisions, raw }
}

export function getAvailableReportStages(root = process.cwd()): ReportStage[] {
  const reportDir = resolveReportDirectory(root)
  return (['before', 'plan', 'after'] as const).filter(stage => fs.existsSync(path.join(reportDir, optimizerReportFilenames[stage])))
}

export function summarizeOptimizerReports(reports: OptimizerReports | ProjectReports): OptimizerReportSummary {
  const raw = 'raw' in reports ? reports.raw : reports
  return {
    reportDir: raw.reportDir,
    stages: {
      before: createStageSummary(raw.before),
      plan: createStageSummary(raw.plan),
      after: createStageSummary(raw.after),
    },
    decisions: raw.decisions.length,
  }
}

export function createPackageSizeComparison(reports: OptimizerReports | ProjectReports): PackageSizeComparison | undefined {
  const raw = 'raw' in reports ? reports.raw : reports
  const baseline = normalizeWechatSizeAnalysis(raw.wechatBefore)
  const optimized = normalizeWechatSizeAnalysis(raw.wechatAfter)
  if (!baseline || !optimized)
    return undefined
  const roots = [...new Set([...baseline.packages.keys(), ...optimized.packages.keys()])]
  return {
    measurement: baseline.measurement === 'official' && optimized.measurement === 'official' ? 'official' : 'estimated',
    baselineTotalSize: baseline.totalSize,
    optimizedTotalSize: optimized.totalSize,
    totalDelta: optimized.totalSize - baseline.totalSize,
    baselineFileCount: baseline.fileCount,
    optimizedFileCount: optimized.fileCount,
    total: {
      baselineSize: baseline.totalSize,
      optimizedSize: optimized.totalSize,
      delta: optimized.totalSize - baseline.totalSize,
      changePercent: baseline.totalSize > 0 ? ((optimized.totalSize - baseline.totalSize) / baseline.totalSize) * 100 : undefined,
    },
    main: roots.map((root) => {
      const before = baseline.packages.get(root)
      const after = optimized.packages.get(root)
      const baselineSize = before?.size ?? 0
      const optimizedSize = after?.size ?? 0
      const delta = optimizedSize - baselineSize
      return {
        root,
        baselineSize,
        optimizedSize,
        delta,
        changePercent: baselineSize > 0 ? (delta / baselineSize) * 100 : undefined,
        baselineFileCount: before?.fileCount ?? 0,
        optimizedFileCount: after?.fileCount ?? 0,
      }
    }).find(item => item.root === 'main'),
    subpackages: roots.map((root) => {
      const before = baseline.packages.get(root)
      const after = optimized.packages.get(root)
      const baselineSize = before?.size ?? 0
      const optimizedSize = after?.size ?? 0
      const delta = optimizedSize - baselineSize
      return {
        root,
        baselineSize,
        optimizedSize,
        delta,
        changePercent: baselineSize > 0 ? (delta / baselineSize) * 100 : undefined,
        baselineFileCount: before?.fileCount ?? 0,
        optimizedFileCount: after?.fileCount ?? 0,
      }
    }).filter(item => item.root !== 'main'),
    packages: roots.map((root) => {
      const before = baseline.packages.get(root)
      const after = optimized.packages.get(root)
      const baselineSize = before?.size ?? 0
      const optimizedSize = after?.size ?? 0
      const delta = optimizedSize - baselineSize
      return { root, baselineSize, optimizedSize, delta, changePercent: baselineSize > 0 ? (delta / baselineSize) * 100 : undefined, baselineFileCount: before?.fileCount ?? 0, optimizedFileCount: after?.fileCount ?? 0 }
    }),
  }
}

export function mergeAnalysisReport(input: CompleteAnalysisReportInput): CompleteAnalysisReport {
  if (!isCompleteAnalysisReportInput(input))
    throw new Error('Incomplete analysis report input')
  const comparison = createPackageSizeComparison({ reportDir: input.projectDir, before: undefined, after: undefined, decisions: input.decisions, wechatBefore: input.before, wechatAfter: input.after })
  if (!comparison)
    throw new Error('Incomplete analysis report measurements')
  const nodes = input.graph.nodes ?? []
  const links = input.graph.links ?? []
  const linkedNodeIds = new Set<string>()
  for (const link of links) {
    if (!link || typeof link !== 'object')
      continue
    const record = link as Record<string, unknown>
    if (typeof record.source === 'string')
      linkedNodeIds.add(record.source)
    if (typeof record.target === 'string')
      linkedNodeIds.add(record.target)
  }
  const linkedNodes = nodes.filter(node => node && typeof node === 'object' && typeof (node as Record<string, unknown>).id === 'string' && linkedNodeIds.has((node as Record<string, string>).id)).length
  return {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    ...input,
    graph: { nodes, links, coverage: { linkedNodes, totalNodes: nodes.length, ratio: nodes.length > 0 ? linkedNodes / nodes.length : 1 } },
    measurement: comparison.measurement,
    comparison,
  }
}

function isCompleteAnalysisReportInput(input: CompleteAnalysisReportInput): boolean {
  return Boolean(input && typeof input.projectDir === 'string' && input.adapter && input.buildEnvironment && input.fingerprint && input.effectiveConfig && Array.isArray(input.effectiveConfig.files) && input.before && input.after && input.before.totals && input.after.totals && Array.isArray(input.before.packages) && Array.isArray(input.after.packages) && input.graph && Array.isArray(input.decisions) && Array.isArray(input.diagnostics))
}

function resolveReportDirectory(root: string): string {
  return path.join(path.resolve(root), optimizerReportCacheDirectory)
}

function toRelativeReportDirectory(): string {
  return optimizerReportCacheDirectory
}

function createStageSummary(report: OptimizerGraphReport | undefined) {
  if (!report)
    return undefined
  return {
    nodes: asArray(report.nodes).length,
    links: asArray(report.links).length,
    placements: Object.keys(report.placements ?? {}).length,
    diagnostics: asArray(report.diagnostics).length,
  }
}

export interface NormalizedStrategyDecision {
  strategyName?: string
  id?: string
  packageName?: string
  status: 'applied' | 'conflict' | 'retained' | 'skipped'
  subpackage?: string
  result?: unknown
  [key: string]: unknown
}

export function normalizeStrategyDecision(decision: unknown): NormalizedStrategyDecision | undefined {
  if (!decision || typeof decision !== 'object')
    return undefined
  const record = decision as Record<string, unknown>
  const result = record.result && typeof record.result === 'object' ? record.result as Record<string, unknown> : {}
  const hasConflict = Boolean(result.conflict && typeof result.conflict === 'object')
  const subpackages = Array.isArray(result.subpackages) ? result.subpackages as unknown[] : []
  const status: NormalizedStrategyDecision['status'] = hasConflict
    ? 'conflict'
    : typeof result.chunk === 'string'
      ? 'applied'
      : subpackages.length > 0
        ? 'retained'
        : 'skipped'
  const subpackage = typeof result.chunk === 'string' ? result.chunk : subpackages.length > 0 ? String(subpackages[0]) : undefined
  return { ...record, status, subpackage } as NormalizedStrategyDecision
}

function normalizeWechatSizeAnalysis(analysis: WechatSizeAnalysis | undefined) {
  if (!analysis)
    return undefined
  const packages = new Map<string, { size: number, fileCount: number }>()
  for (const item of analysis.packages ?? []) {
    if (!item || !item.root)
      continue
    packages.set(item.root, { size: asFiniteNumber(item.size), fileCount: asFiniteNumber(item.fileCount) })
  }
  return {
    measurement: analysis.measurement ?? 'estimated',
    totalSize: asFiniteNumber(analysis.totals?.size),
    fileCount: asFiniteNumber(analysis.totals?.fileCount),
    packages,
  }
}

function readJsonIfExists<T>(filename: string): T | undefined {
  if (!fs.existsSync(filename))
    return undefined
  try {
    return JSON.parse(fs.readFileSync(filename, 'utf8')) as T
  }
  catch {
    return undefined
  }
}

function readArrayIfExists(filename: string): unknown[] {
  const value = readJsonIfExists<unknown>(filename)
  return Array.isArray(value) ? value : []
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function asFiniteNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}
