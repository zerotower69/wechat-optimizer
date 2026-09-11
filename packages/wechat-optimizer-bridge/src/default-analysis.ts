import type { AnalysisAnalyzer, AnalysisMeasurement } from './analysis-orchestrator'
import { createHash } from 'node:crypto'
import path from 'node:path'
import process from 'node:process'
import { loadOptimizerReports } from '@kaitow/wechat-optimizer-core'
import { AnalysisManager } from './analysis-orchestrator'
import { inspectProject } from './project-inspection'

export async function createDefaultAnalysisManager(root: string): Promise<AnalysisManager> {
  const inspection = inspectProject({ root })
  const analyzer = await createAnalyzer(root)
  return new AnalysisManager({
    root,
    adapter: inspection.adapter,
    mode: process.env.WECHAT_OPTIMIZER_MODE === 'optimize' ? 'optimize' : 'analyze',
    fingerprint: createHash('sha256').update(JSON.stringify(inspection.plan ?? null)).digest('hex'),
    analyzer,
  })
}

async function createAnalyzer(root: string): Promise<AnalysisAnalyzer> {
  try {
    const artifactAnalyzerModule = '@kaitow/wechat-artifact-analyzer'
    const artifactAnalyzer = await import(artifactAnalyzerModule) as unknown as { measureWechatSize: (options: { projectDir: string, artifactDir: string, stage: 'before' | 'after', outputDir: string }) => Promise<AnalysisMeasurement> }
    return {
      measure: (stage, outputDirectory) => artifactAnalyzer.measureWechatSize({
        projectDir: root,
        artifactDir: path.resolve(root, outputDirectory),
        stage: stage === 'baseline' ? 'before' : 'after',
        outputDir: outputDirectory,
      }),
      graph: async () => {
        const reports = loadOptimizerReports(root)
        const graph = reports.plan ?? reports.before ?? reports.after
        if (!graph) {
          return { nodes: [], links: [], diagnostics: [{ kind: 'graph-unavailable', level: 'warning', message: 'No source dependency graph report was published by the build plugin.' }] }
        }
        return {
          nodes: Array.isArray(graph.nodes) ? graph.nodes : [],
          links: Array.isArray(graph.links) ? graph.links : [],
          diagnostics: Array.isArray(graph.diagnostics) ? graph.diagnostics : [],
        }
      },
    }
  }
  catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return {
      measure: async () => ({ measurement: 'estimated', diagnostics: [{ code: 'ANALYZER_UNAVAILABLE', severity: 'warning', message: `Artifact analyzer unavailable; using estimated measurement. ${reason}` }], totals: { size: 0, fileCount: 0 }, packages: [] }),
      graph: async () => ({ nodes: [], links: [], diagnostics: [{ kind: 'analyzer-unavailable', level: 'warning', message: `Artifact analyzer unavailable; analysis remains startable. ${reason}` }] }),
    }
  }
}
