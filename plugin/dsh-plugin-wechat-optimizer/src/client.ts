import type { Context } from '@deepseek-ai/cordis'
import type {
  DshCallInput,
  DshCanonicalResult,
  DshExperimentSummary,
  DshRenderGraphDescriptor,
  DshToolName,
} from './protocol'

/** No-op browser plugin: the Host owns report access and the Harness owns rendering. */
export const inject: readonly string[] = []

export function apply(_ctx: Context): void {}

export interface DshClientTransport {
  call: (tool: DshToolName, input?: DshCallInput) => Promise<unknown>
}

export interface DshClient {
  summary: () => Promise<DshExperimentSummary>
  query: (input?: DshCallInput) => Promise<DshCanonicalResult>
  trace: (input: DshCallInput) => Promise<DshCanonicalResult>
  renderGraph: (input?: DshCallInput) => Promise<DshRenderGraphDescriptor>
}

export function createDshClient(transport: DshClientTransport): DshClient {
  return {
    summary: () => callAs<DshExperimentSummary>(transport, 'experiment-summary'),
    query: input => callAs<DshCanonicalResult>(transport, 'bounded-graph-query', input),
    trace: input => callAs<DshCanonicalResult>(transport, 'trace', input),
    renderGraph: input => callAs<DshRenderGraphDescriptor>(transport, 'render-graph-descriptor', input),
  }
}

async function callAs<T>(transport: DshClientTransport, tool: DshToolName, input?: DshCallInput): Promise<T> {
  const result = await transport.call(tool, input)
  return result as T
}
