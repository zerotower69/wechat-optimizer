import type { LayeredGraphQueryInput, LayeredGraphQueryResult, LayeredGraphSummary } from './layered-graph-contract'
import type { OptimizerGraphReport, OptimizerReports } from './report'
import { normalizeLayeredGraphQuery } from './layered-graph-contract'

export interface LayeredGraphQueryService {
  query: (input?: LayeredGraphQueryInput) => LayeredGraphQueryResult
  summary: () => LayeredGraphSummary
}

export function createLayeredGraphQueryService(reports: OptimizerReports): LayeredGraphQueryService {
  const layers = new Map<string, { nodes: unknown[], relations: unknown[] }>()
  const add = (layer: string, report: OptimizerGraphReport | undefined) => {
    if (!report)
      return
    layers.set(layer, { nodes: Array.isArray(report.nodes) ? report.nodes : [], relations: Array.isArray(report.links) ? report.links : [] })
  }
  add('source', reports.source)
  add('bundle:before', reports.before)
  add('bundle:plan', reports.plan)
  add('bundle:after', reports.after)
  add('artifact', reports.artifact)
  const provenanceRelations = Array.isArray(reports.provenance?.relations) ? reports.provenance.relations : []
  const fingerprint = reports.provenance?.fingerprint ?? reports.artifact?.fingerprint ?? 'unavailable'
  const graphRef = reports.provenance?.graphRef ?? 'layered:unknown'
  return {
    query(input = {}) {
      const query = normalizeLayeredGraphQuery(input)
      const selected = query.layer
        ? [query.layer === 'bundle' ? (layers.has('bundle:after') ? 'bundle:after' : layers.has('bundle:plan') ? 'bundle:plan' : 'bundle:before') : query.layer]
        : query.stage
          ? [query.stage === 'after' && layers.has('artifact') ? 'artifact' : `bundle:${query.stage}`]
          : [...layers.keys()]
      let nodes = selected.flatMap(layer => layers.get(layer)?.nodes ?? [])
      if (query.nodeId) {
        const nodeId = query.nodeId
        nodes = nodes.filter(node => typeof node === 'object' && node !== null && Object.values(node as Record<string, unknown>).includes(nodeId))
      }
      const relations = selected.flatMap(layer => layers.get(layer)?.relations ?? [])
      if (!query.layer)
        relations.push(...provenanceRelations)
      const parsedOffset = query.continuationToken?.startsWith('offset:') ? Number.parseInt(query.continuationToken.slice(7), 10) : 0
      const offset = Number.isFinite(parsedOffset) && parsedOffset >= 0 ? parsedOffset : 0
      const limitedNodes = nodes.slice(offset, offset + query.maxNodes)
      const limitedRelations = relations.slice(offset, offset + query.maxRelations)
      const truncated = offset + query.maxNodes < nodes.length || offset + query.maxRelations < relations.length
      return { graphRef, fingerprint, nodes: limitedNodes, relations: limitedRelations, totalNodes: nodes.length, totalRelations: relations.length, truncated, continuationToken: truncated ? `offset:${offset + Math.min(query.maxNodes, query.maxRelations)}` : undefined, diagnostics: layers.size ? [] : ['No layered graph report is available.'] }
    },
    summary() {
      const availableLayers = [...new Set([...layers.keys()].map(layer => layer.startsWith('bundle:') ? 'bundle' : layer))] as ('source' | 'bundle' | 'artifact')[]
      return { graphRef, fingerprint, availableLayers, nodeCount: [...layers.values()].reduce((total, layer) => total + layer.nodes.length, 0), relationCount: [...layers.values()].reduce((total, layer) => total + layer.relations.length, provenanceRelations.length), diagnosticsCount: 0 }
    },
  }
}
