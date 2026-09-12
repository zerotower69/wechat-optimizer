import type { DependencyProvenanceReport, SourceDependencyGraph } from '@kaitow/wechat-optimizer-core'
import type { OptimizationGraphStages, ReportOptions, StrategyDecision } from '../../type'
import type { StaticDependencyGraphSnapshot } from './static-dependency-graph'
import fs from 'node:fs'
import path from 'node:path'

export interface OptimizationReportPayload {
  rootDir: string
  options: ReportOptions
  graph?: StaticDependencyGraphSnapshot
  sourceGraph?: SourceDependencyGraph
  provenance?: DependencyProvenanceReport
  stages?: OptimizationGraphStages
  decisions: readonly StrategyDecision[]
}

function resolveOutputPath(rootDir: string, option: boolean | undefined, defaultFilename: string) {
  if (!option) {
    return undefined
  }
  return path.join(rootDir, 'node_modules/.cache/zero-wechat-optimizer', defaultFilename)
}

function normalizeGraphOptions(graph: ReportOptions['graph']): NonNullable<Exclude<ReportOptions['graph'], boolean>> | undefined {
  if (graph === true) {
    return { source: true, before: true, plan: true, after: true, artifact: true }
  }
  return graph || undefined
}

function writeJson(outputPath: string, value: unknown) {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true })
  fs.writeFileSync(outputPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

/** 将通用图快照和策略决策暴露给可视化或自定义构建报告。 */
export function emitOptimizationReports(payload: OptimizationReportPayload) {
  const { rootDir, options, graph, sourceGraph, provenance, stages, decisions } = payload
  const graphOptions = normalizeGraphOptions(options.graph)
  if (sourceGraph) {
    options.onSourceGraph?.(sourceGraph)
    const sourcePath = resolveOutputPath(rootDir, graphOptions?.source, 'dependency-graph.source.json')
    if (sourcePath)
      writeJson(sourcePath, sourceGraph)
  }
  if (graph) {
    options.onGraph?.(graph)
    const graphPath = resolveOutputPath(rootDir, graphOptions?.plan, 'dependency-graph.plan.json')
    if (graphPath) {
      writeJson(graphPath, graph)
    }
  }
  if (provenance) {
    options.onProvenance?.(provenance)
    const provenancePath = resolveOutputPath(rootDir, graphOptions?.artifact, 'dependency-provenance.json')
    if (provenancePath)
      writeJson(provenancePath, provenance)
  }

  if (stages?.after) {
    options.onArtifactGraph?.(stages.after)
    const artifactPath = resolveOutputPath(rootDir, graphOptions?.artifact, 'dependency-graph.artifact.json')
    if (artifactPath)
      writeJson(artifactPath, stages.after)
  }

  if (stages && Object.keys(stages).length > 0) {
    options.onGraphStages?.(stages)
    const stageOutputs: Array<[keyof OptimizationGraphStages, string]> = [
      ['before', 'dependency-graph.before.json'],
      ['plan', 'dependency-graph.plan.json'],
      ['after', 'dependency-graph.after.json'],
    ]
    for (const [stage, filename] of stageOutputs) {
      const snapshot = stages[stage]
      const stagePath = resolveOutputPath(rootDir, graphOptions?.[stage], filename)
      if (snapshot && stagePath) {
        writeJson(stagePath, snapshot)
      }
    }
  }

  options.onDecisions?.(decisions)
  const decisionsPath = resolveOutputPath(rootDir, options.decisions, 'strategy-decisions.json')
  if (decisionsPath) {
    writeJson(decisionsPath, decisions)
  }
}
