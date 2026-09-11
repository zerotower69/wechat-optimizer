import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { createDiagnostics, loadInspectorConfig, loadProjectReports, readProjectManifest, resolveSourceLocation } from '@kaitow/wechat-optimizer-core'

export { createOptimizerMcpHttpHandler } from './http'
export type { OptimizerMcpHttpHandler } from './http'
export { registerOptimizerPrompts } from './prompts'
export { registerOptimizerResources } from './resources'
export { createOptimizerMcpServer } from './server'
export type { OptimizerMcpServerOptions } from './server'

export interface OptimizerMcpContext {
  root: string
}
export interface OptimizerMcpPolicy {
  allowMutations: boolean
  allowGitMutations: boolean
}
export function getOptimizerRevision(context: OptimizerMcpContext): string {
  const current = path.join(context.root, 'node_modules/.cache/zero-wechat-optimizer/current.json')
  if (fs.existsSync(current))
    return createHash('sha256').update(fs.readFileSync(current)).digest('hex')
  return createHash('sha256').update(JSON.stringify(getOptimizerReports(context))).digest('hex')
}
export function getOptimizerPolicy(context: OptimizerMcpContext, override?: Partial<OptimizerMcpPolicy>): OptimizerMcpPolicy {
  const config = getOptimizerConfig(context).config as unknown as Record<string, unknown>
  const mcp = config.mcp && typeof config.mcp === 'object' ? config.mcp as Record<string, unknown> : {}
  return {
    allowMutations: override?.allowMutations ?? mcp.allowMutations === true,
    allowGitMutations: override?.allowGitMutations ?? mcp.allowGitMutations === true,
  }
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
