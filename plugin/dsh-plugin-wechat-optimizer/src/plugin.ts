import type { Context } from '@deepseek-ai/cordis'
import type { DshHost } from './host'
import type { DshCallInput, DshToolName } from './protocol'
import { defineTool } from '@deepseek-ai/dsh-tools'
import z from '@deepseek-ai/schemastery'
import { createDshHost } from './host'

export const name = 'dsh-plugin-wechat-optimizer'
export const inject = ['tools']

export interface DshPluginConfig {
  /** Root of the UniApp project whose optimizer reports are read. */
  root?: string
}

export const Config: z<DshPluginConfig> = z.object({
  root: z.string(),
})

type ToolInput = DshCallInput & Record<string, unknown>

const queryParameters = {
  root: { type: 'string' as const, description: 'Project root containing optimizer reports.' },
  stage: { type: 'string' as const, enum: ['before', 'plan', 'after'] as const },
  layer: { type: 'string' as const, enum: ['source', 'bundle', 'artifact'] as const },
  graphRef: { type: 'string' as const },
  nodeId: { type: 'string' as const },
  subpackage: { type: 'string' as const },
  packageName: { type: 'string' as const },
  relationKind: { type: 'string' as const },
  depth: { type: 'integer' as const },
  maxNodes: { type: 'integer' as const },
  maxRelations: { type: 'integer' as const },
  continuationToken: { type: 'string' as const },
}

const toolOutput = {
  schema: {
    type: 'object' as const,
    additionalProperties: true as const,
  },
  render: (_args: unknown, value: unknown) => [{ type: 'text' as const, text: JSON.stringify(value) }],
}

export function apply(ctx: Context, config: DshPluginConfig = {}): void {
  const host = createDshHost(config)
  registerTool(ctx, host, 'experiment-summary', 'Return the current optimizer run summary, available graph layers, counts, diagnostics, and evidence IDs.', {}, toolOutput)
  registerTool(ctx, host, 'compare-runs', 'Compare optimizer reports from two project roots without exposing the full graph.', {
    root: queryParameters.root,
    baselineRoot: { type: 'string' as const },
    comparisonRoot: { type: 'string' as const },
    baselineRun: { type: 'string' as const, description: 'Historical run id under the project optimizer cache.' },
    comparisonRun: { type: 'string' as const, description: 'Historical run id under the project optimizer cache.' },
  }, toolOutput)
  registerTool(ctx, host, 'hotspots', 'Return bounded high-degree dependency hotspots for the requested graph slice.', queryParameters, toolOutput)
  registerTool(ctx, host, 'bounded-graph-query', 'Query a bounded slice of the layered dependency graph. Use continuationToken for another page.', queryParameters, toolOutput)
  registerTool(ctx, host, 'trace', 'Trace one node and its directly connected dependency relations within bounded depth.', {
    ...queryParameters,
    nodeId: { type: 'string' as const, required: true, description: 'Node id to trace.' },
  }, toolOutput)
  registerTool(ctx, host, 'diagnostics', 'Return actionable optimizer diagnostics, including why unresolved nodes could not be resolved.', {
    root: queryParameters.root,
  }, toolOutput)
  registerTool(ctx, host, 'render-graph-descriptor', 'Return a bounded browser graph descriptor containing only renderable nodes and edges.', queryParameters, toolOutput)
}

function registerTool(
  ctx: Context,
  host: DshHost,
  tool: DshToolName,
  description: string,
  parameters: Record<string, unknown>,
  output: typeof toolOutput,
): void {
  ctx.tools.register(defineTool({
    name: `wechat_optimizer_${tool.replaceAll('-', '_')}`,
    description,
    parameters,
    output,
    isConcurrencySafe: () => true,
    execute: (args: ToolInput) => host.call(tool, args),
  }))
}
