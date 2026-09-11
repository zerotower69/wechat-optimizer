import type { CustomAdapter, ProjectAdapter, ResolvedProjectAdapter } from './adapter'
import type { AnalysisProject } from './project'
import { assertValidAnalysisPlan } from './adapter'
import { Taro1WebpackAdapter, Taro2WebpackAdapter, Taro3WebpackAdapter } from './adapters/taro-webpack'
import { UniAppViteAdapter } from './adapters/uniapp-vite'
import { UniAppWebpackAdapter } from './adapters/uniapp-webpack'
import { WechatNativeAdapter } from './adapters/wechat-native'
import { createDiagnostics } from './diagnostics'

/** 配置文件可以使用的内置适配器 ID。适配器实现由 Core 内部统一加载。 */
export type BuiltInAdapterId = 'uniapp-vite' | 'uniapp-webpack' | 'taro1-webpack' | 'taro2-webpack' | 'taro3-webpack' | 'wechat-native'
/** 配置文件使用的适配器 ID 类型，限制为 Core 已注册的内置适配器。 */
export type AdapterId = BuiltInAdapterId

export type AdapterReference = ProjectAdapter | BuiltInAdapterId

export const BUILT_IN_ADAPTERS: readonly ProjectAdapter[] = [
  UniAppViteAdapter,
  UniAppWebpackAdapter,
  Taro1WebpackAdapter,
  Taro2WebpackAdapter,
  Taro3WebpackAdapter,
  WechatNativeAdapter,
]

/** 根据配置文件中的 ID 获取 Core 内置适配器。 */
export function resolveBuiltInAdapter(id: string): ProjectAdapter | undefined {
  return BUILT_IN_ADAPTERS.find(adapter => adapter.id === id)
}

export { Taro1WebpackAdapter, Taro2WebpackAdapter, Taro3WebpackAdapter } from './adapters/taro-webpack'
export { UniAppViteAdapter } from './adapters/uniapp-vite'
export { UniAppWebpackAdapter } from './adapters/uniapp-webpack'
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

  const builtInAdapters = options.builtInAdapters ?? BUILT_IN_ADAPTERS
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
    diagnostics: createDiagnostics(best[0].diagnostics),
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
