import type { OptimizerReports as CoreOptimizerReports } from '@kaitow/wechat-optimizer-core'
import type {
  DshCallInput,
  DshCanonicalResult,
  DshEvidence,
  DshExperimentSummary,
  DshLayer,
  DshRenderGraphDescriptor,
  DshRunComparison,
  DshToolName,
} from './protocol'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {
  createPackageSizeComparison,
  loadOptimizerReports,
} from '@kaitow/wechat-optimizer-core'
import * as core from '@kaitow/wechat-optimizer-core'
import { normalizeDshQuery } from './protocol'

export interface DshBridgeProvider {
  call: (tool: DshToolName, input?: DshCallInput) => DshToolResponse | Promise<DshToolResponse>
}

export type DshToolResponse
  = | DshCanonicalResult
    | DshExperimentSummary
    | DshRunComparison
    | DshRenderGraphDescriptor

type DshToolResponseFor<Tool extends DshToolName>
  = Tool extends 'experiment-summary' ? DshExperimentSummary
    : Tool extends 'compare-runs' ? DshRunComparison
      : Tool extends 'render-graph-descriptor' ? DshRenderGraphDescriptor
        : DshCanonicalResult

export interface DshHostOptions {
  root?: string
  reports?: DshReports
  bridge?: DshBridgeProvider
}

export interface DshHost {
  call: <Tool extends DshToolName>(tool: Tool, input?: DshCallInput) => DshToolResponseFor<Tool> | Promise<DshToolResponseFor<Tool>>
}

interface DshGraphReport {
  nodes?: unknown[]
  links?: unknown[]
  relations?: unknown[]
  diagnostics?: unknown[]
  placements?: Record<string, unknown>
  fingerprint?: string
}

export type DshReports = CoreOptimizerReports & {
  source?: DshGraphReport
  artifact?: DshGraphReport
  provenance?: {
    graphRef?: string
    fingerprint?: string
    relations?: unknown[]
    coverage?: Record<string, unknown>
  }
}

interface DshQueryResult {
  graphRef: string
  fingerprint: string
  nodes: readonly unknown[]
  relations: readonly unknown[]
  totalNodes: number
  totalRelations: number
  truncated: boolean
  continuationToken?: string
  diagnostics: readonly string[]
}

interface DshQueryService {
  query: (input?: DshCallInput) => DshQueryResult
  summary: () => {
    graphRef: string
    fingerprint: string
    availableLayers: ('source' | 'bundle' | 'artifact')[]
    nodeCount: number
    relationCount: number
    diagnosticsCount: number
  }
}

const graphTools = new Set<DshToolName>([
  'experiment-summary',
  'compare-runs',
  'hotspots',
  'bounded-graph-query',
  'trace',
  'diagnostics',
  'render-graph-descriptor',
])

function createQueryService(reports: DshReports): DshQueryService {
  const compatibleService = createCompatibleQueryService(reports)
  const createLayeredGraphQueryService = (core as unknown as {
    createLayeredGraphQueryService?: (reports: unknown) => DshQueryService
  }).createLayeredGraphQueryService
  const coreService = createLayeredGraphQueryService?.(reports)
  const baseService = coreService ?? compatibleService
  return {
    query: (input) => {
      const result = input?.subpackage || input?.packageName || input?.relationKind || input?.nodeId || input?.depth
        || input?.layer || input?.stage || input?.graphRef || input?.continuationToken
        ? compatibleService.query(input)
        : baseService.query(input)
      return enrichQueryResult(result, reports, input)
    },
    summary: () => ({
      ...baseService.summary(),
      diagnosticsCount: collectDiagnostics(reports).length,
    }),
  }
}

function createCompatibleQueryService(reports: DshReports): DshQueryService {
  const layers = new Map<string, { nodes: unknown[], relations: unknown[] }>()
  const add = (layer: string, report: DshGraphReport | undefined) => {
    if (report) {
      layers.set(layer, {
        nodes: Array.isArray(report.nodes) ? report.nodes : [],
        relations: Array.isArray(report.links) ? report.links : Array.isArray(report.relations) ? report.relations : [],
      })
    }
  }
  add('source', reports.source)
  add('bundle:before', reports.before as DshGraphReport | undefined)
  add('bundle:plan', reports.plan as DshGraphReport | undefined)
  add('bundle:after', reports.after as DshGraphReport | undefined)
  add('artifact', reports.artifact)
  const provenanceRelations = Array.isArray(reports.provenance?.relations) ? reports.provenance.relations : []
  const fingerprint = reports.provenance?.fingerprint ?? reports.artifact?.fingerprint ?? 'unavailable'
  const graphRef = reports.provenance?.graphRef ?? 'layered:unknown'
  return {
    query(input = {}) {
      const query = normalizeDshQuery(input)
      const selected = query.layer
        ? [query.layer === 'bundle' ? (layers.has('bundle:after') ? 'bundle:after' : layers.has('bundle:plan') ? 'bundle:plan' : 'bundle:before') : query.layer]
        : query.stage
          ? [query.stage === 'after' && layers.has('artifact') ? 'artifact' : `bundle:${query.stage}`]
          : [...layers.keys()]
      let nodes = selected.flatMap(layer => layers.get(layer)?.nodes ?? [])
      let relations = selected.flatMap(layer => layers.get(layer)?.relations ?? [])
      if (!query.layer)
        relations.push(...provenanceRelations)
      if (query.graphRef && query.graphRef !== graphRef) {
        return { graphRef, fingerprint, nodes: [], relations: [], totalNodes: 0, totalRelations: 0, truncated: false, diagnostics: [`Requested graphRef ${query.graphRef} is unavailable.`] }
      }
      if (query.subpackage)
        nodes = nodes.filter(node => matchesNodeField(node, ['subpackage', 'subpackageRoot'], query.subpackage!))
      if (query.packageName)
        nodes = nodes.filter(node => matchesNodeField(node, ['packageName', 'nodeModulePackage'], query.packageName!))
      if (query.relationKind)
        relations = relations.filter(relation => relationKind(relation) === query.relationKind)
      if (query.subpackage || query.packageName) {
        const visibleNodeIds = new Set(nodes.map((node, index) => nodeId(node, index)))
        relations = relations.filter((relation) => {
          const endpoints = relationEndpoints(relation)
          return endpoints && visibleNodeIds.has(endpoints.source) && visibleNodeIds.has(endpoints.target)
        })
      }
      if (query.nodeId) {
        const reachableNodeIds = traceNodeIds(query.nodeId, relations, query.depth)
        nodes = nodes.filter((node, index) => reachableNodeIds.has(nodeId(node, index)))
        relations = relations.filter((relation) => {
          const endpoints = relationEndpoints(relation)
          return endpoints && reachableNodeIds.has(endpoints.source) && reachableNodeIds.has(endpoints.target)
        })
      }
      const offsetValue = query.continuationToken?.startsWith('offset:') ? Number.parseInt(query.continuationToken.slice(7), 10) : 0
      const offset = Number.isFinite(offsetValue) && offsetValue >= 0 ? offsetValue : 0
      const limitedNodes = nodes.slice(offset, offset + query.maxNodes)
      const limitedRelations = relations.slice(offset, offset + query.maxRelations)
      const truncated = offset + query.maxNodes < nodes.length || offset + query.maxRelations < relations.length
      return {
        graphRef,
        fingerprint,
        nodes: limitedNodes,
        relations: limitedRelations,
        totalNodes: nodes.length,
        totalRelations: relations.length,
        truncated,
        continuationToken: truncated ? `offset:${offset + Math.min(query.maxNodes, query.maxRelations)}` : undefined,
        diagnostics: layers.size ? collectUnresolvedDiagnostics(reports) : ['No layered graph report is available.'],
      }
    },
    summary() {
      const availableLayers = [...new Set([...layers.keys()].map(layer => layer.startsWith('bundle:') ? 'bundle' : layer))] as ('source' | 'bundle' | 'artifact')[]
      return {
        graphRef,
        fingerprint,
        availableLayers,
        nodeCount: [...layers.values()].reduce((total, layer) => total + layer.nodes.length, 0),
        relationCount: [...layers.values()].reduce((total, layer) => total + layer.relations.length, provenanceRelations.length),
        diagnosticsCount: collectUnresolvedDiagnostics(reports).length,
      }
    },
  }
}

export function createDshHost(options: DshHostOptions = {}): DshHost {
  const reports = options.reports ?? loadDshReports(options.root)
  const queryService = createQueryService(reports)

  const call = (tool: DshToolName, input: DshCallInput = {}): DshToolResponse | Promise<DshToolResponse> => {
    if (!graphTools.has(tool))
      throw new Error(`Unsupported DSH tool: ${tool}`)
    if (options.bridge)
      return options.bridge.call(tool, input)
    return callLocalTool(tool, input, reports, queryService)
  }

  return {
    call: call as DshHost['call'],
  }
}

function callLocalTool(
  tool: DshToolName,
  input: DshCallInput,
  reports: DshReports,
  queryService: DshQueryService,
): DshToolResponse {
  switch (tool) {
    case 'experiment-summary':
      return createSummary(reports, queryService)
    case 'compare-runs':
      return compareRuns(input, reports, queryService)
    case 'hotspots':
      return createHotspots(input, queryService)
    case 'bounded-graph-query':
      return toCanonicalResult(queryService.query(input))
    case 'trace':
      return createTrace(input, queryService)
    case 'diagnostics':
      return createDiagnostics(reports, queryService)
    case 'render-graph-descriptor':
      return createRenderDescriptor(input, queryService)
  }
}

function createSummary(
  reports: DshReports,
  queryService: DshQueryService,
): DshExperimentSummary {
  const summary = queryService.summary()
  const diagnostics = collectDiagnostics(reports)
  return {
    schemaVersion: 1,
    graphRef: summary.graphRef,
    fingerprint: summary.fingerprint,
    availableLayers: summary.availableLayers,
    nodeCount: summary.nodeCount,
    relationCount: summary.relationCount,
    diagnosticsCount: diagnostics.length,
    coverage: reports.provenance?.coverage as DshExperimentSummary['coverage'],
    evidence: [
      evidence('report', reportReference(reports)),
      ...diagnostics.map(value => evidence('diagnostic', value)),
    ],
  }
}

function compareRuns(
  input: DshCallInput,
  currentReports: DshReports,
  currentQueryService: DshQueryService,
): DshRunComparison {
  const defaultRoot = path.resolve(currentReports.reportDir, '..', '..', '..')
  const baseline = loadDshReportsAtRun(input.baselineRun, input.baselineRoot ?? input.root ?? defaultRoot)
  const comparison = loadDshReportsAtRun(input.comparisonRun, input.comparisonRoot ?? input.root ?? defaultRoot)
  const baselineService = createQueryService(baseline)
  const comparisonService = createQueryService(comparison)
  const baselineSummary = createSummary(baseline, baselineService)
  const comparisonSummary = createSummary(comparison, comparisonService)
  return {
    schemaVersion: 1,
    baseline: baselineSummary,
    comparison: comparisonSummary,
    sizeComparison: createPackageSizeComparison({
      reportDir: comparison.reportDir,
      before: comparison.before,
      plan: comparison.plan,
      after: comparison.after,
      decisions: comparison.decisions,
      wechatBefore: baseline.wechatAfter ?? baseline.wechatBefore,
      wechatAfter: comparison.wechatAfter,
      artifact: comparison.artifact,
      provenance: comparison.provenance,
    } as CoreOptimizerReports),
    evidence: [
      evidence('report', reportReference(baseline)),
      evidence('report', reportReference(comparison)),
      evidence('measurement', `${currentQueryService.summary().fingerprint}:${currentReports.provenance?.graphRef ?? 'current'}`),
    ],
  }
}

function createHotspots(
  input: DshCallInput,
  queryService: DshQueryService,
): DshCanonicalResult {
  const result = queryService.query(input)
  const query = normalizeDshQuery(input)
  const degrees = new Map<string, number>()
  for (const relation of result.relations) {
    const endpoints = relationEndpoints(relation)
    if (!endpoints)
      continue
    degrees.set(endpoints.source, (degrees.get(endpoints.source) ?? 0) + 1)
    degrees.set(endpoints.target, (degrees.get(endpoints.target) ?? 0) + 1)
  }
  const nodes = result.nodes
    .map((node, index) => ({ node, id: nodeId(node, index), degree: degrees.get(nodeId(node, index)) ?? 0 }))
    .sort((left, right) => right.degree - left.degree)
    .slice(0, query.maxNodes)
    .map(item => ({ ...asRecord(item.node), id: item.id, degree: item.degree }))
  return withEvidence({ ...result, nodes, relations: [] })
}

function createTrace(
  input: DshCallInput,
  queryService: DshQueryService,
): DshCanonicalResult {
  if (!input.nodeId) {
    const result = queryService.query({ ...input, maxNodes: 1, maxRelations: 1 })
    return withEvidence({ ...result, nodes: [], relations: [], diagnostics: [...result.diagnostics, 'trace requires nodeId'] })
  }
  const query = normalizeDshQuery(input)
  const result = queryService.query({ ...input, maxNodes: query.maxNodes, maxRelations: query.maxRelations })
  const relations = result.relations.filter((relation) => {
    const endpoints = relationEndpoints(relation)
    return endpoints?.source === input.nodeId || endpoints?.target === input.nodeId
  })
  return withEvidence({ ...result, relations, totalRelations: relations.length, truncated: false, continuationToken: undefined })
}

function createDiagnostics(
  reports: DshReports,
  queryService: DshQueryService,
): DshCanonicalResult {
  const diagnostics = collectDiagnostics(reports)
  return withEvidence({
    ...queryService.query({ maxNodes: 1, maxRelations: 1 }),
    nodes: [],
    relations: [],
    totalNodes: 0,
    totalRelations: 0,
    diagnostics,
    truncated: false,
    continuationToken: undefined,
  })
}

function createRenderDescriptor(
  input: DshCallInput,
  queryService: DshQueryService,
): DshRenderGraphDescriptor {
  const result = queryService.query(input)
  const nodes = result.nodes.map((node, index) => {
    const record = asRecord(node)
    const id = sanitizeString(nodeId(node, index))
    return {
      id,
      label: asString(record?.normalizedId) ?? asString(record?.label) ?? id,
      layer: inferLayer(record),
      scope: asString(record?.scope) ?? asString(record?.subpackageRoot),
    }
  })
  const nodeIds = new Set(nodes.map(node => node.id))
  const edges = result.relations.flatMap((relation, index) => {
    const record = asRecord(relation)
    const endpoints = relationEndpoints(relation)
    const source = endpoints ? sanitizeString(endpoints.source) : undefined
    const target = endpoints ? sanitizeString(endpoints.target) : undefined
    return source && target && nodeIds.has(source) && nodeIds.has(target)
      ? [{ id: sanitizeString(relationId(relation, index)), source, target, kind: relationKind(record) }]
      : []
  })
  return {
    schemaVersion: 1,
    graphRef: result.graphRef,
    fingerprint: result.fingerprint,
    nodes,
    edges,
    totalNodes: result.totalNodes,
    totalRelations: result.totalRelations,
    diagnostics: result.diagnostics,
    evidence: [
      ...nodes.map(node => evidence('node', node.id)),
      ...edges.map(edge => evidence('relation', edge.id)),
      ...result.diagnostics.map(value => evidence('diagnostic', value)),
    ],
    truncated: result.truncated,
    continuationToken: result.continuationToken,
  }
}

function toCanonicalResult(result: DshQueryResult): DshCanonicalResult {
  return withEvidence(result)
}

function withEvidence(result: Omit<DshCanonicalResult, 'evidence'> | DshQueryResult): DshCanonicalResult {
  return {
    ...result,
    nodes: result.nodes.map(sanitizeValue),
    relations: result.relations.map(sanitizeValue),
    diagnostics: result.diagnostics.map(sanitizeString),
    evidence: [
      ...result.nodes.map((node, index) => evidence('node', sanitizeString(nodeId(node, index)))),
      ...result.relations.map((relation, index) => evidence('relation', sanitizeString(relationId(relation, index)))),
      ...result.diagnostics.map(value => evidence('diagnostic', sanitizeString(value))),
    ],
  }
}

function enrichQueryResult(result: DshQueryResult, reports: DshReports, input: DshCallInput): DshQueryResult {
  const query = normalizeDshQuery(input)
  const unresolvedLayer = query.layer === 'source'
    ? 'source'
    : query.layer === 'bundle' || (query.stage !== undefined && query.stage !== 'after')
      ? 'bundle'
      : undefined
  const nodes = unresolvedLayer === undefined
    ? result.nodes
    : result.nodes.map(node => annotateUnresolvedNode(node, unresolvedLayer, reports))
  return {
    ...result,
    nodes,
    diagnostics: [...new Set([...result.diagnostics, ...collectUnresolvedDiagnostics(reports)])],
  }
}

function annotateUnresolvedNode(value: unknown, layer: 'source' | 'bundle', reports: DshReports): unknown {
  const record = asRecord(value)
  if (!record || record.unresolved === true)
    return value
  const targetReport = layer === 'source'
    ? reports.before ?? reports.plan ?? reports.after
    : reports.artifact
  const targetNodes = Array.isArray(targetReport?.nodes) ? targetReport.nodes : []
  const sourceId = graphNodeId(value)
  if (!sourceId || targetNodes.some(target => graphIdsMatch(sourceId, graphNodeId(target))))
    return value
  const reason = layer === 'source' ? 'not-in-bundle-report' : 'not-in-artifact-report'
  const targetLabel = layer === 'source' ? 'bundle' : 'artifact'
  return {
    ...record,
    unresolved: true,
    unresolvedReason: reason,
    unresolvedMessage: targetNodes.length === 0
      ? `无法解析：${targetLabel} 阶段报告不存在，无法建立映射。`
      : `无法解析：在 ${targetLabel} 阶段报告中找不到与当前节点匹配的输出。`,
  }
}

function graphNodeId(value: unknown): string | undefined {
  const record = asRecord(value)
  return asString(record?.normalizedId) ?? asString(record?.id) ?? asString(record?.source)
}

function graphIdsMatch(source: string | undefined, target: string | undefined): boolean {
  if (!source || !target)
    return false
  const left = normalizeGraphId(source)
  const right = normalizeGraphId(target)
  return left === right || right.endsWith(`/${left}`)
}

function normalizeGraphId(value: string): string {
  return value.replace(/\\/g, '/').split('?')[0].replace(/^\0/, '').replace(/^\/+/, '')
}

function collectDiagnostics(reports: DshReports): string[] {
  const values = [reports.source, reports.before, reports.plan, reports.after, reports.artifact]
    .flatMap(report => report?.diagnostics ?? [])
  return [...new Set([...values.map(formatDiagnostic), ...collectUnresolvedDiagnostics(reports)])]
}

function collectUnresolvedDiagnostics(reports: DshReports): string[] {
  const coverage = reports.provenance?.coverage
  if (!coverage || typeof coverage !== 'object')
    return []
  return Object.entries(coverage).flatMap(([name, value]) => {
    const metric = asRecord(value)
    const unresolved = metric?.unresolved
    if (typeof unresolved !== 'number' || unresolved <= 0)
      return []
    const reason = name === 'sourceToBundle' ? 'not-in-bundle-report' : 'not-in-artifact-report'
    return [`${name}: ${unresolved} 个节点无法解析，原因是 ${reason}，目标阶段中没有匹配的输出节点。`]
  })
}

function loadDshReports(root?: string): DshReports {
  const reports = loadOptimizerReports(root) as DshReports
  return {
    ...reports,
    source: normalizeGraphReport(reports.source ?? readJson<DshGraphReport>(path.join(reports.reportDir, 'dependency-graph.source.json'))),
    artifact: normalizeGraphReport(reports.artifact ?? readJson<DshGraphReport>(path.join(reports.reportDir, 'dependency-graph.artifact.json'))),
    provenance: reports.provenance ?? readJson<DshReports['provenance']>(path.join(reports.reportDir, 'dependency-provenance.json')),
  }
}

function loadDshReportsAtRun(runId: string | undefined, root: string): DshReports {
  if (!runId)
    return loadDshReports(root)
  if (!/^[\w.-]+$/.test(runId))
    return loadDshReports(root)
  const reportDir = path.join(root, 'node_modules/.cache/zero-wechat-optimizer/runs', runId)
  if (!fs.existsSync(reportDir))
    return loadDshReports(root)
  const read = <T>(filename: string): T | undefined => readJson<T>(path.join(reportDir, filename))
  const reports = {
    reportDir,
    source: read<DshGraphReport>('dependency-graph.source.json'),
    before: read<DshGraphReport>('dependency-graph.before.json'),
    plan: read<DshGraphReport>('dependency-graph.plan.json'),
    after: read<DshGraphReport>('dependency-graph.after.json'),
    decisions: read<unknown[]>('strategy-decisions.json') ?? [],
    wechatBefore: read<CoreOptimizerReports['wechatBefore']>('wechat-size.before.json'),
    wechatAfter: read<CoreOptimizerReports['wechatAfter']>('wechat-size.after.json'),
    artifact: read<DshGraphReport>('dependency-graph.artifact.json'),
    provenance: read<DshReports['provenance']>('dependency-provenance.json'),
  } as DshReports
  return {
    ...reports,
    source: normalizeGraphReport(reports.source),
    artifact: normalizeGraphReport(reports.artifact),
  }
}

function normalizeGraphReport(report: DshGraphReport | undefined): DshGraphReport | undefined {
  if (!report)
    return undefined
  if (Array.isArray(report.links) || !Array.isArray(report.relations))
    return report
  return { ...report, links: report.relations }
}

function readJson<T>(filename: string): T | undefined {
  if (!fs.existsSync(filename))
    return undefined
  try {
    return JSON.parse(fs.readFileSync(filename, 'utf8')) as T
  }
  catch {
    return undefined
  }
}

function formatDiagnostic(value: unknown): string {
  if (typeof value === 'string')
    return sanitizeString(value)
  const record = asRecord(value)
  if (record) {
    const message = asString(record.message) ?? asString(record.reason)
    if (message)
      return sanitizeString(message)
  }
  return sanitizeString(stableStringify(value))
}

function reportReference(reports: DshReports): string {
  const graphRef = reports.provenance?.graphRef
  const fingerprint = reports.provenance?.fingerprint ?? reports.artifact?.fingerprint
  return graphRef || fingerprint ? `${graphRef ?? 'layered:unknown'}:${fingerprint ?? 'unavailable'}` : `report:${hash(reports.reportDir)}`
}

function matchesNodeField(value: unknown, fields: string[], expected: string): boolean {
  const record = asRecord(value)
  return fields.some(field => record?.[field] === expected)
}

function relationKind(value: unknown): string | undefined {
  const record = asRecord(value)
  return asString(record?.kind) ?? asString(record?.type) ?? asString(record?.referenceType) ?? asString(record?.reason)
}

function relationEndpoints(value: unknown): { source: string, target: string } | undefined {
  const record = asRecord(value)
  const source = asString(record?.source) ?? asString(record?.sourceId)
  const target = asString(record?.target) ?? asString(record?.targetId)
  return source && target ? { source, target } : undefined
}

function traceNodeIds(startNodeId: string, relations: readonly unknown[], depth: number): Set<string> {
  const visited = new Set([startNodeId])
  let frontier = new Set([startNodeId])
  for (let currentDepth = 0; currentDepth < depth && frontier.size > 0; currentDepth++) {
    const next = new Set<string>()
    for (const relation of relations) {
      const endpoints = relationEndpoints(relation)
      if (!endpoints)
        continue
      if (frontier.has(endpoints.source) && !visited.has(endpoints.target))
        next.add(endpoints.target)
      if (frontier.has(endpoints.target) && !visited.has(endpoints.source))
        next.add(endpoints.source)
    }
    next.forEach(value => visited.add(value))
    frontier = next
  }
  return visited
}

function sanitizeValue(value: unknown): unknown {
  if (typeof value === 'string')
    return sanitizeString(value)
  if (Array.isArray(value))
    return value.map(sanitizeValue)
  if (!value || typeof value !== 'object')
    return value
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, sanitizeValue(entry)]))
}

function sanitizeString(value: string): string {
  return value.replace(/(?:[A-Za-z]:[\\/]|\/(?:Users|home|var|tmp)\/)[^\s"'`]+/g, matched => `<path:${hash(matched)}>`)
}

function evidence(kind: DshEvidence['kind'], ref: unknown): DshEvidence {
  const normalizedRef = typeof ref === 'string' ? ref : stableStringify(ref)
  return { id: `dsh:${kind}:${hash(normalizedRef)}`, kind, ref: normalizedRef }
}

function nodeId(value: unknown, _index: number): string {
  return asString(asRecord(value)?.id) ?? `node:${hash(value)}`
}

function relationId(value: unknown, _index: number): string {
  return asString(asRecord(value)?.id) ?? `relation:${hash(value)}`
}

function inferLayer(record: Record<string, unknown> | undefined): DshLayer | undefined {
  const value = asString(record?.layer) ?? asString(record?.stage)
  if (value === 'source' || value === 'bundle' || value === 'artifact')
    return value
  return undefined
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function hash(value: unknown): string {
  return crypto.createHash('sha1').update(stableStringify(value)).digest('hex').slice(0, 12)
}

function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(value))
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value))
    return value.map(sortValue)
  if (!value || typeof value !== 'object')
    return value
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([left], [right]) => left.localeCompare(right)).map(([key, entry]) => [key, sortValue(entry)]))
}
