import type { LayeredGraphQueryResult } from './layered-graph-contract'
import { describe, expect, it } from 'vitest'
import { normalizeLayeredGraphQuery } from './layered-graph-contract'
import { createLayeredGraphQueryService } from './layered-graph-query'

describe('layered graph query contract', () => {
  it('represents bounded and replayable results', () => {
    const result: LayeredGraphQueryResult = {
      graphRef: 'run-1:source',
      fingerprint: 'fp-1',
      nodes: [],
      relations: [],
      totalNodes: 501,
      totalRelations: 1001,
      truncated: true,
      continuationToken: 'next-1',
      diagnostics: [],
    }
    expect(result).toMatchObject({ graphRef: 'run-1:source', truncated: true, continuationToken: 'next-1' })
  })

  it('clamps query bounds before a provider executes', () => {
    expect(normalizeLayeredGraphQuery({ depth: 99, maxNodes: 9999, maxRelations: 0 })).toMatchObject({
      depth: 10,
      maxNodes: 500,
      maxRelations: 1,
    })
  })

  it('queries the canonical source, bundle, and artifact reports with bounds', () => {
    const service = createLayeredGraphQueryService({
      reportDir: '/tmp/report',
      source: { nodes: [{ id: 'source-a' }], links: [{ source: 'source-a', target: 'source-b' }] },
      plan: { nodes: [{ id: 'bundle-a' }], links: [] },
      artifact: { nodes: [{ id: 'artifact-a' }], links: [], fingerprint: 'artifact-fp' },
      decisions: [],
      provenance: { graphRef: 'layered:run', fingerprint: 'run-fp', relations: [], coverage: {} },
    })
    const firstPage = service.query({ maxNodes: 2 })
    expect(firstPage).toMatchObject({ graphRef: 'layered:run', fingerprint: 'run-fp', totalNodes: 3, truncated: true, continuationToken: 'offset:2' })
    expect(service.query({ maxNodes: 2, continuationToken: firstPage.continuationToken })).toMatchObject({ nodes: [{ id: 'artifact-a' }], truncated: false })
    expect(service.summary()).toMatchObject({ availableLayers: ['source', 'bundle', 'artifact'], nodeCount: 3 })
  })
})
