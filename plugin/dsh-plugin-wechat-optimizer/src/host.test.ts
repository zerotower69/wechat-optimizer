import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { createDshHost } from './host'

const reports = {
  reportDir: 'fixture',
  source: {
    nodes: [{ id: 'source-a', normalizedId: 'src/a.ts' }, { id: 'source-b' }],
    links: [{ id: 'source-link', source: 'source-a', target: 'source-b', type: 'imports' }],
    diagnostics: [{ code: 'unresolved', reason: 'virtual module has no emitted artifact' }],
  },
  after: {
    nodes: [{ id: 'artifact-a', normalizedId: 'dist/a.js' }],
    links: [],
  },
  artifact: {
    nodes: [{ id: 'artifact-a', normalizedId: 'dist/a.js' }],
    links: [],
    fingerprint: 'fixture-fingerprint',
  },
  decisions: [],
  provenance: {
    graphRef: 'layered:fixture',
    fingerprint: 'fixture-fingerprint',
    relations: [],
  },
}

describe('dsh host', () => {
  it('returns a summary and exposes legacy diagnostics as reasons', async () => {
    const host = createDshHost({ reports })
    const summary = await host.call('experiment-summary')

    expect(summary).toMatchObject({
      graphRef: 'layered:fixture',
      diagnosticsCount: 1,
      availableLayers: ['source', 'bundle', 'artifact'],
    })
    expect(summary.evidence.some(item => item.kind === 'diagnostic' && item.ref.includes('virtual module'))).toBe(true)
  })

  it('bounds graph queries and returns a continuation token', async () => {
    const host = createDshHost({ reports: {
      ...reports,
      source: { nodes: Array.from({ length: 3 }, (_, index) => ({ id: `node-${index}` })), links: [] },
    } })
    const first = await host.call('bounded-graph-query', { layer: 'source', maxNodes: 2 })

    expect(first).toMatchObject({ totalNodes: 3, truncated: true, continuationToken: 'offset:2' })
    expect(first.evidence.every(item => item.id.startsWith('dsh:'))).toBe(true)
  })

  it('traces only relations connected to the requested node', async () => {
    const host = createDshHost({ reports: {
      ...reports,
      source: {
        nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
        links: [{ source: 'a', target: 'b' }, { source: 'b', target: 'c' }],
      },
    } })
    const trace = await host.call('trace', { layer: 'source', nodeId: 'b' })

    expect(trace.nodes).toHaveLength(3)
    expect(trace.relations).toHaveLength(2)
    expect(trace.evidence.every(item => item.kind !== 'measurement')).toBe(true)
  })

  it('does not expose mutation tools', () => {
    const host = createDshHost({ reports })
    expect(() => host.call('write-placement' as never)).toThrow(/unsupported/i)
  })

  it('compares reports from two project roots', async () => {
    const baselineRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-baseline-'))
    const comparisonRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-comparison-'))
    try {
      for (const [root, size] of [[baselineRoot, 100], [comparisonRoot, 80]] as const) {
        const reportDir = path.join(root, 'node_modules/.cache/zero-wechat-optimizer')
        fs.mkdirSync(reportDir, { recursive: true })
        fs.writeFileSync(path.join(reportDir, 'dependency-provenance.json'), JSON.stringify({ graphRef: `run:${size}`, fingerprint: `fp:${size}`, relations: [] }))
        fs.writeFileSync(path.join(reportDir, 'wechat-size.before.json'), JSON.stringify({ totals: { size, fileCount: 1 }, packages: [{ root: 'main', size, fileCount: 1 }] }))
        fs.writeFileSync(path.join(reportDir, 'wechat-size.after.json'), JSON.stringify({ totals: { size, fileCount: 1 }, packages: [{ root: 'main', size, fileCount: 1 }] }))
      }

      const host = createDshHost({ root: comparisonRoot })
      const result = await host.call('compare-runs', { baselineRoot, comparisonRoot })

      expect(result).toMatchObject({ baseline: { fingerprint: 'fp:100' }, comparison: { fingerprint: 'fp:80' } })
      expect(result.sizeComparison).toMatchObject({ totalDelta: -20 })
    }
    finally {
      fs.rmSync(baselineRoot, { recursive: true, force: true })
      fs.rmSync(comparisonRoot, { recursive: true, force: true })
    }
  })

  it('marks unresolved nodes with an actionable reason for the frontend', async () => {
    const host = createDshHost({ reports: {
      ...reports,
      before: { nodes: [{ id: 'bundle-a', normalizedId: 'bundle/a.js' }], links: [] },
      provenance: {
        ...reports.provenance,
        coverage: { sourceToBundle: { exact: 0, derived: 0, unresolved: 1 } },
      },
    } })
    const result = await host.call('bounded-graph-query', { layer: 'source', maxNodes: 10 })

    expect(result.nodes[0]).toMatchObject({
      unresolved: true,
      unresolvedReason: 'not-in-bundle-report',
    })
    expect(result.nodes[0]).toHaveProperty('unresolvedMessage')
    expect(result.diagnostics[0]).toContain('sourceToBundle')
  })
})
