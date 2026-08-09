import {
  createPackageSizeComparison,
  loadOptimizerReports,
  optimizerReportFilenames,
  summarizeOptimizerReports,
} from '@zero/uniapp-optimizer-core'
import type {
  OptimizerGraphReport,
  OptimizerReportStage,
  OptimizerReports,
  OptimizerReportSummary,
  PackageSizeComparison,
  PackageSizeComparisonItem,
  WechatSizeAnalysis,
} from '@zero/uniapp-optimizer-core'
import { createModuleIndex } from './module-index'
import type { ModuleIndex } from './module-index'

export { createPackageSizeComparison, loadOptimizerReports, optimizerReportFilenames, summarizeOptimizerReports }
export const loadOptimizationReport = loadOptimizerReports
export type { OptimizerGraphReport, OptimizerReportStage, OptimizerReports, OptimizerReportSummary, PackageSizeComparison, PackageSizeComparisonItem, WechatSizeAnalysis }

export interface VisualizationNode {
  id: string
  label: string
  stage: OptimizerReportStage
  scope: string
  subpackage?: string
  packageName?: string
  extension?: string
  chunk?: string
  isEntry?: boolean
}

export interface VisualizationLink {
  source: string
  target: string
  type?: string
  referenceType?: string
  request?: string
}

export interface VisualizationStage {
  stage: OptimizerReportStage
  nodes: VisualizationNode[]
  links: VisualizationLink[]
  diagnostics: unknown[]
  summary: {
    nodes: number
    links: number
    packages: number
    subpackages: number
    duplicatePackages: number
  }
}

export interface CrossSubpackageReference {
  source: string
  target: string
  sourceSubpackage?: string
  targetSubpackage?: string
  type?: string
  referenceType?: string
  request?: string
}

export interface VisualizationModel {
  schemaVersion: 1
  reportDir: string
  stages: Partial<Record<OptimizerReportStage, VisualizationStage>>
  moduleIndexes: Partial<Record<OptimizerReportStage, ModuleIndex>>
  decisions: unknown[]
  crossSubpackageReferences: CrossSubpackageReference[]
  wechat?: unknown
  sizeComparison?: PackageSizeComparison
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function getPlacement(report: OptimizerGraphReport, id: string) {
  return asRecord(report.placements?.[id])
}

function normalizeNode(report: OptimizerGraphReport, stage: OptimizerReportStage, value: unknown, index: number): VisualizationNode {
  const node = asRecord(value) ?? {}
  const id = asString(node.id) ?? `${stage}:node:${index}`
  const placement = getPlacement(report, id)
  const chunk = asString(node.chunk) ?? asString(placement?.chunk)
  const subpackage = asString(node.subpackageRoot)
    ?? asString(node.subpackage)
    ?? asString(placement?.subpackageRoot)
    ?? (chunk?.includes('/') ? chunk.split('/').slice(0, -2).join('/') : undefined)
  const packageName = asString(node.nodeModulePackage) ?? asString(node.packageName)
  return {
    id,
    label: asString(node.normalizedId) ?? id,
    stage,
    scope: asString(node.scope) ?? (packageName ? 'node-modules' : 'main'),
    subpackage,
    packageName,
    extension: asString(node.extension),
    chunk,
    isEntry: typeof node.isEntry === 'boolean' ? node.isEntry : undefined,
  }
}

function normalizeLink(value: unknown): VisualizationLink | undefined {
  const link = asRecord(value)
  if (!link) return undefined
  const source = asString(link.source)
  const target = asString(link.target)
  if (!source || !target) return undefined
  return {
    source,
    target,
    type: asString(link.type),
    referenceType: asString(link.referenceType),
    request: asString(link.request),
  }
}

function createVisualizationStage(report: OptimizerGraphReport, stage: OptimizerReportStage): VisualizationStage {
  const nodes = (report.nodes ?? []).map((node, index) => normalizeNode(report, stage, node, index))
  const nodeIds = new Set(nodes.map(node => node.id))
  const links = (report.links ?? [])
    .map(normalizeLink)
    .filter((link): link is VisualizationLink => !!link)
    .filter(link => nodeIds.has(link.source) && nodeIds.has(link.target))
  const packageNames = new Set(nodes.map(node => node.packageName).filter((value): value is string => !!value))
  const subpackages = new Set(nodes.map(node => node.subpackage).filter((value): value is string => !!value))
  const packageSubpackages = new Map<string, Set<string | undefined>>()
  for (const node of nodes) {
    if (!node.packageName) continue
    const values = packageSubpackages.get(node.packageName) ?? new Set<string | undefined>()
    values.add(node.subpackage)
    packageSubpackages.set(node.packageName, values)
  }
  const duplicatePackages = [...packageSubpackages.values()].filter(values => values.size > 1).length
  return {
    stage,
    nodes,
    links,
    diagnostics: report.diagnostics ?? [],
    summary: {
      nodes: nodes.length,
      links: links.length,
      packages: packageNames.size,
      subpackages: subpackages.size,
      duplicatePackages,
    },
  }
}

export function findCrossSubpackageReferences(reports: OptimizerReports): CrossSubpackageReference[] {
  const report = reports.after ?? reports.plan ?? reports.before
  if (!report) return []
  const stage = reports.after ? 'after' : reports.plan ? 'plan' : 'before'
  const normalized = createVisualizationStage(report, stage)
  const nodesById = new Map(normalized.nodes.map(node => [node.id, node]))
  return normalized.links.flatMap((link) => {
    const source = nodesById.get(link.source)
    const target = nodesById.get(link.target)
    if (!source || !target || !target.subpackage || source.subpackage === target.subpackage) return []
    return [{
      source: link.source,
      target: link.target,
      sourceSubpackage: source.subpackage,
      targetSubpackage: target.subpackage,
      type: link.type,
      referenceType: link.referenceType,
      request: link.request,
    }]
  })
}

export function createVisualizationModel(reports: OptimizerReports): VisualizationModel {
  const stages: Partial<Record<OptimizerReportStage, VisualizationStage>> = {}
  const moduleIndexes: Partial<Record<OptimizerReportStage, ModuleIndex>> = {}
  for (const stage of ['before', 'plan', 'after'] as const) {
    const report = reports[stage]
    if (report) {
      const visualizationStage = createVisualizationStage(report, stage)
      stages[stage] = visualizationStage
      moduleIndexes[stage] = createModuleIndex(visualizationStage)
    }
  }
  return {
    schemaVersion: 1,
    reportDir: reports.reportDir,
    stages,
    moduleIndexes,
    decisions: reports.decisions ?? [],
    crossSubpackageReferences: findCrossSubpackageReferences(reports),
    wechat: reports.wechatAfter,
    sizeComparison: createPackageSizeComparison(reports),
  }
}
