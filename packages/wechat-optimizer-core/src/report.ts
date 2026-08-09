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
  totals?: { size?: number, fileCount?: number }
  packages?: Array<{ root?: string, size?: number, fileCount?: number }>
}

export interface OptimizerReports {
  reportDir: string
  before?: OptimizerGraphReport
  plan?: OptimizerGraphReport
  after?: OptimizerGraphReport
  decisions: unknown[]
  wechatBefore?: WechatSizeAnalysis
  wechatAfter?: WechatSizeAnalysis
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
  baselineTotalSize: number
  optimizedTotalSize: number
  totalDelta: number
  baselineFileCount: number
  optimizedFileCount: number
  packages: PackageSizeComparisonItem[]
}

export function loadOptimizerReports(root = process.cwd()): OptimizerReports {
  const reportDir = resolveReportDirectory(root)
  return {
    reportDir,
    before: readJsonIfExists<OptimizerGraphReport>(path.join(reportDir, optimizerReportFilenames.before)),
    plan: readJsonIfExists<OptimizerGraphReport>(path.join(reportDir, optimizerReportFilenames.plan)),
    after: readJsonIfExists<OptimizerGraphReport>(path.join(reportDir, optimizerReportFilenames.after)),
    decisions: readArrayIfExists(path.join(reportDir, optimizerReportFilenames.decisions)),
    wechatBefore: readJsonIfExists<WechatSizeAnalysis>(path.join(reportDir, optimizerReportFilenames.wechatBefore)),
    wechatAfter: readJsonIfExists<WechatSizeAnalysis>(path.join(reportDir, optimizerReportFilenames.wechatAfter)),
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
    baselineTotalSize: baseline.totalSize,
    optimizedTotalSize: optimized.totalSize,
    totalDelta: optimized.totalSize - baseline.totalSize,
    baselineFileCount: baseline.fileCount,
    optimizedFileCount: optimized.fileCount,
    packages: roots.map((root) => {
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
    }),
  }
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
