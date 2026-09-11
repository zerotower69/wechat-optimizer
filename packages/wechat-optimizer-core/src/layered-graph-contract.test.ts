import type { LayeredGraphQueryResult } from './layered-graph-contract'
import { describe, expect, it } from 'vitest'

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
})
