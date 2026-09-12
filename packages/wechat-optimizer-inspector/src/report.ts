import type {
  CrossSubpackageReference,
  OptimizerGraphReport,
  OptimizerReports,
  OptimizerReportStage,
  OptimizerReportSummary,
  PackageSizeComparison,
  PackageSizeComparisonItem,
  VisualizationLink,
  VisualizationNode,
  VisualizationStage,
  WechatSizeAnalysis,
} from '@kaitow/wechat-optimizer-core'
import type { ModuleIndex } from './module-index'
import {
  createLayeredGraphQueryService,
  createPackageSizeComparison,
  createVisualizationStage,
  findCrossSubpackageReferences,
  loadOptimizerReports,
  optimizerReportFilenames,
  summarizeOptimizerReports,
} from '@kaitow/wechat-optimizer-core'
import { createModuleIndex } from './module-index'

export {
  createPackageSizeComparison,
  createVisualizationStage,
  findCrossSubpackageReferences,
  loadOptimizerReports,
  optimizerReportFilenames,
  summarizeOptimizerReports,
}
export const loadOptimizationReport = loadOptimizerReports
export type {
  CrossSubpackageReference,
  OptimizerGraphReport,
  OptimizerReports,
  OptimizerReportStage,
  OptimizerReportSummary,
  PackageSizeComparison,
  PackageSizeComparisonItem,
  VisualizationLink,
  VisualizationNode,
  VisualizationStage,
  WechatSizeAnalysis,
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
  layeredGraph: ReturnType<ReturnType<typeof createLayeredGraphQueryService>['summary']>
}

export function createVisualizationModel(reports: OptimizerReports): VisualizationModel {
  const queryService = createLayeredGraphQueryService(reports)
  const stages: Partial<Record<OptimizerReportStage, VisualizationStage>> = {}
  const moduleIndexes: Partial<Record<OptimizerReportStage, ModuleIndex>> = {}
  for (const stage of ['before', 'plan', 'after'] as const) {
    const report = reports[stage]
    if (report) {
      const queried = queryService.query({ stage })
      const visualizationStage = createVisualizationStage({ nodes: [...queried.nodes], links: [...queried.relations], diagnostics: [...queried.diagnostics] }, stage)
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
    layeredGraph: createLayeredGraphQueryService(reports).summary(),
  }
}
