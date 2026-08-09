import { createDiagnostics, loadInspectorConfig, loadProjectReports, readProjectManifest, resolveSourceLocation } from '@zero/wechat-optimizer-core'

export { registerOptimizerPrompts } from './prompts'
export { registerOptimizerResources } from './resources'
export { createOptimizerMcpServer } from './server'
export type { OptimizerMcpServerOptions } from './server'

export interface OptimizerMcpContext {
  root: string
}
export function getOptimizerProject(context: OptimizerMcpContext) {
  return readProjectManifest(context.root)
}
export function getOptimizerReports(context: OptimizerMcpContext) {
  return loadProjectReports(context.root)
}
export function getOptimizerConfig(context: OptimizerMcpContext) {
  const value = loadInspectorConfig({ root: context.root })
  return { source: value.source, diagnostics: value.diagnostics, config: value.config }
}
export function getOptimizerDiagnostics(context: OptimizerMcpContext) {
  const reports = loadProjectReports(context.root)
  return createDiagnostics(Object.values(reports.stages).flatMap(stage => stage?.diagnostics ?? []).map(item => ({ kind: 'report', context: typeof item === 'object' && item ? item as Record<string, unknown> : undefined })))
}
export function resolveOptimizerSource(context: OptimizerMcpContext, nodeId: string) {
  return resolveSourceLocation({ root: context.root, nodeId })
}
