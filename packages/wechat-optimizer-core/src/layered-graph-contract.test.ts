import type { LayeredGraphQueryResult } from './layered-graph-contract'
import { describe, expect, it } from 'vitest'
import { normalizeLayeredGraphQuery } from './layered-graph-contract'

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
})
