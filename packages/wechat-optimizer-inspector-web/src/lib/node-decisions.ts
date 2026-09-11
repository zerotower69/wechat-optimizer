export interface StrategyDecisionInput {
  id: string
  packageName?: string
  strategyName?: string
  status?: string
  subpackage?: string
  result?: { group?: string, chunk?: string, reason?: string }
}

export interface DecisionNodeInput {
  id: string
  packageName?: string
}

export interface NodeDecisionSummary {
  key: string
  match: 'module' | 'package'
  strategyName: string
  status: string
  target: string
  reason: string
  count: number
}

/** 为右侧节点详情选择少量可解释的策略结果，避免渲染全量决策表。 */
export function selectNodeDecisions(
  node: DecisionNodeInput | undefined,
  decisions: readonly StrategyDecisionInput[],
): NodeDecisionSummary[] {
  if (!node)
    return []
  const exact = decisions.filter(decision => isSameModule(node, decision))
  const candidates = exact.length > 0
    ? exact
    : node.packageName
      ? decisions.filter(decision => decision.packageName === node.packageName)
      : []
  const match: NodeDecisionSummary['match'] = exact.length > 0 ? 'module' : 'package'
  const summaries = new Map<string, NodeDecisionSummary>()
  for (const decision of candidates) {
    const strategyName = decision.strategyName ?? '默认策略'
    const status = decision.status ?? 'applied'
    const target = decision.result?.chunk ?? decision.subpackage ?? decision.result?.group ?? '-'
    const reason = decision.result?.reason ?? '-'
    const key = [strategyName, status, target, reason].join('\u0000')
    const current = summaries.get(key)
    if (current)
      current.count += 1
    else summaries.set(key, { key, match, strategyName, status, target, reason, count: 1 })
  }
  return [...summaries.values()]
}

function isSameModule(node: DecisionNodeInput, decision: StrategyDecisionInput): boolean {
  const nodeId = normalizeId(node.id)
  const decisionId = normalizeId(decision.id)
  if (nodeId === decisionId)
    return true
  if (!node.packageName || decision.packageName !== node.packageName)
    return false
  return packageRelativePath(nodeId, node.packageName) === packageRelativePath(decisionId, node.packageName)
}

function normalizeId(value: string): string {
  return value.split('\\').join('/').split('?')[0]
}

function packageRelativePath(value: string, packageName: string): string {
  for (const directory of ['node_modules', 'node-modules']) {
    const marker = `/${directory}/${packageName}/`
    const index = value.lastIndexOf(marker)
    if (index >= 0)
      return value.slice(index + marker.length)
    const leadingMarker = `${directory}/${packageName}/`
    if (value.startsWith(leadingMarker))
      return value.slice(leadingMarker.length)
  }
  return value
}
