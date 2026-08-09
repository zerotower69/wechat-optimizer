import type { BridgeClient, BridgeHealth } from './bridge-client'

export interface HomeManifestSnapshot {
  project: { name?: string, version?: string, root?: string }
  packages: { main: { name?: string, version?: string }, subpackages: Array<{ root: string, name?: string }> }
  packageManager?: string
  reportStages: string[]
  diagnostics: unknown[]
}

export interface HomeSummarySnapshot {
  stages: Partial<Record<'before' | 'plan' | 'after', { nodes: number, links: number, placements: number, diagnostics: number }>>
  availableStages: Array<'before' | 'plan' | 'after'>
  decisions: Array<Record<string, unknown>>
  sizeComparison?: {
    baselineTotalSize: number
    optimizedTotalSize: number
    totalDelta: number
    packages: Array<{ root: string, baselineSize: number, optimizedSize: number, delta: number, changePercent?: number }>
  } | null
  wechat: boolean
}

export interface DecisionCounts {
  total: number
  applied: number
  conflict: number
  retained: number
  skipped: number
}

export interface HomeDashboard {
  health: BridgeHealth
  manifest: HomeManifestSnapshot
  summary?: HomeSummarySnapshot
  config?: { source?: string, diagnostics: readonly unknown[] }
  decisions: DecisionCounts
}

export async function loadHomeDashboard(client: BridgeClient): Promise<HomeDashboard> {
  const health = await client.health()
  const manifest = await client.manifest() as HomeManifestSnapshot
  let summary: HomeSummarySnapshot | undefined
  try {
    summary = await client.summary() as HomeSummarySnapshot
  }
  catch {
    summary = undefined
  }
  let config: HomeDashboard['config']
  if (client.hasToken()) {
    try {
      const value = await client.config() as { source?: string, diagnostics?: readonly unknown[] }
      config = { source: value.source, diagnostics: value.diagnostics ?? [] }
    }
    catch {
      config = undefined
    }
  }
  return { health, manifest, summary, config, decisions: countDecisions(summary?.decisions ?? []) }
}

export function countDecisions(decisions: readonly unknown[]): DecisionCounts {
  const counts: DecisionCounts = { total: 0, applied: 0, conflict: 0, retained: 0, skipped: 0 }
  for (const decision of decisions) {
    if (!decision || typeof decision !== 'object')
      continue
    counts.total += 1
    const status = String((decision as Record<string, unknown>).status ?? '')
    if (status === 'applied')
      counts.applied += 1
    else if (status === 'conflict')
      counts.conflict += 1
    else if (status === 'retained')
      counts.retained += 1
    else counts.skipped += 1
  }
  return counts
}
