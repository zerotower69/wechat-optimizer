import type { CustomAdapter, ProjectAdapter, ResolvedProjectAdapter } from './adapter'
import type { AnalysisProject } from './project'
import { assertValidAnalysisPlan } from './adapter'
import { UniAppViteAdapter } from './adapters/uniapp-vite'
import { WechatNativeAdapter } from './adapters/wechat-native'
import { createDiagnostics } from './diagnostics'

export { UniAppViteAdapter } from './adapters/uniapp-vite'
export { WechatNativeAdapter } from './adapters/wechat-native'

export interface ResolveProjectAdapterOptions {
  project: AnalysisProject
  explicitAdapter?: ProjectAdapter
  customAdapter?: CustomAdapter
  builtInAdapters?: readonly ProjectAdapter[]
}

export function resolveProjectAdapter(options: ResolveProjectAdapterOptions): ResolvedProjectAdapter {
  if (options.explicitAdapter) {
    return {
      adapter: protectAdapter(options.explicitAdapter, options.project),
      source: 'explicit',
      candidates: [options.explicitAdapter],
      diagnostics: [],
    }
  }

  if (options.customAdapter) {
    return {
      adapter: protectAdapter(options.customAdapter, options.project),
      source: 'custom',
      candidates: [options.customAdapter],
      diagnostics: [],
    }
  }

  const builtInAdapters = options.builtInAdapters ?? [UniAppViteAdapter, WechatNativeAdapter]
  const candidates = builtInAdapters.flatMap((adapter) => {
    const detection = adapter.detect?.(options.project)
    if (!detection || detection.confidence <= 0)
      return []
    return [{ adapter, confidence: detection.confidence, reasons: detection.reasons, diagnostics: detection.diagnostics ?? [] }]
  })
  if (!candidates.length) {
    return { candidates: [], diagnostics: [] }
  }

  const highestConfidence = Math.max(...candidates.map(candidate => candidate.confidence))
  const best = candidates.filter(candidate => candidate.confidence === highestConfidence)
  if (best.length > 1) {
    const diagnostics = createDiagnostics([{
      kind: 'adapter-conflict',
      level: 'error',
      message: `Project adapters have the same confidence: ${best.map(candidate => candidate.adapter.id).join(', ')}.`,
      context: { candidates: best.map(candidate => ({ id: candidate.adapter.id, confidence: candidate.confidence, reasons: candidate.reasons })) },
      suggestion: 'Select an explicit adapter or remove the conflicting built-in adapter.',
    }])
    return { candidates: candidates.map(candidate => candidate.adapter), diagnostics }
  }

  return {
    adapter: protectAdapter(best[0].adapter, options.project),
    source: 'builtin',
    candidates: candidates.map(candidate => candidate.adapter),
    diagnostics: createDiagnostics(candidates.flatMap(candidate => candidate.diagnostics)),
  }
}

function protectAdapter(adapter: ProjectAdapter, project: AnalysisProject): ProjectAdapter {
  assertValidAnalysisPlan(adapter.createPlan(project))
  return {
    ...adapter,
    createPlan: project => assertValidAnalysisPlan(adapter.createPlan(project)),
  }
}

export const selectProjectAdapter = resolveProjectAdapter
