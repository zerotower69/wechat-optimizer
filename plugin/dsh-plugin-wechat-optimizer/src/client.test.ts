import { describe, expect, it } from 'vitest'
import { createDshClient } from './client'

describe('dsh client', () => {
  it('only delegates canonical browser transport calls', async () => {
    const calls: string[] = []
    const client = createDshClient({
      call: async (tool) => {
        calls.push(tool)
        if (tool === 'experiment-summary')
          return { schemaVersion: 1, graphRef: 'g', fingerprint: 'f', availableLayers: [], nodeCount: 0, relationCount: 0, diagnosticsCount: 0, evidence: [] }
        if (tool === 'render-graph-descriptor')
          return { schemaVersion: 1, graphRef: 'g', fingerprint: 'f', nodes: [], edges: [], truncated: false }
        return { graphRef: 'g', fingerprint: 'f', nodes: [], relations: [], totalNodes: 0, totalRelations: 0, truncated: false, diagnostics: [], evidence: [] }
      },
    })

    await client.summary()
    await client.query({ maxNodes: 2 })
    await client.trace({ nodeId: 'node-a' })
    await client.renderGraph()

    expect(calls).toEqual(['experiment-summary', 'bounded-graph-query', 'trace', 'render-graph-descriptor'])
  })
})
