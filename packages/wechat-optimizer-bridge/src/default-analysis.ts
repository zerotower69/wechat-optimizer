import type { AnalysisAnalyzer, AnalysisMeasurement } from './analysis-orchestrator'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { AnalysisManager } from './analysis-orchestrator'
import { inspectProject } from './project-inspection'

export async function createDefaultAnalysisManager(root: string): Promise<AnalysisManager> {
  const inspection = inspectProject({ root })
  const analyzer = await createAnalyzer(root)
  return new AnalysisManager({
    root,
    adapter: inspection.adapter,
    fingerprint: createHash('sha256').update(JSON.stringify(inspection.plan ?? null)).digest('hex'),
    analyzer,
  })
}

async function createAnalyzer(root: string): Promise<AnalysisAnalyzer> {
  try {
    const artifactAnalyzerModule = '@zero/wechat-artifact-analyzer'
    const artifactAnalyzer = await import(artifactAnalyzerModule) as unknown as { measureWechatSize: (options: { projectDir: string, artifactDir: string, stage: 'before' | 'after', outputDir: string }) => Promise<AnalysisMeasurement> }
    return {
      measure: (stage, outputDirectory) => artifactAnalyzer.measureWechatSize({
        projectDir: root,
        artifactDir: path.resolve(root, outputDirectory),
        stage: stage === 'baseline' ? 'before' : 'after',
        outputDir: outputDirectory,
      }),
      graph: async () => ({ nodes: [], links: [], diagnostics: [{ kind: 'graph-unavailable', level: 'warning', message: 'Default Bridge analyzer does not include a graph provider.' }] }),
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
