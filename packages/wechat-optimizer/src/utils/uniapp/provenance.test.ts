import { describe, expect, it } from 'vitest'
import { buildDependencyProvenanceReport } from './provenance'

describe('dependency provenance', () => {
  it('reports exact, derived, and unresolved coverage deterministically', () => {
    const source = {
      schemaVersion: 1 as const,
      stage: 'before' as const,
      fingerprint: 'source-fp',
      nodes: [
        { id: 'src/App.vue', kind: 'source-file', name: 'App.vue', scope: 'main' as const },
        { id: 'src/missing.vue', kind: 'source-file', name: 'missing.vue', scope: 'main' as const },
      ],
      relations: [],
      diagnostics: [],
    }
    const bundle = {
      nodes: [{ normalizedId: 'src/App.vue' }, { normalizedId: 'src/other.ts' }],
      links: [],
    } as never
    const artifact = {
      nodes: [{ id: 'pages/src/App.vue' }, { id: 'static/other.js' }],
      links: [],
      diagnostics: [],
    } as never

    const first = buildDependencyProvenanceReport(source, bundle, artifact)
    const second = buildDependencyProvenanceReport(source, bundle, artifact)

    expect(first.coverage.sourceToBundle).toEqual({ exact: 1, derived: 0, unresolved: 1 })
    expect(first.coverage.bundleToArtifact).toEqual({ exact: 0, derived: 1, unresolved: 1 })
    expect(first.coverage.sourceToArtifact).toEqual({ exact: 0, derived: 1, unresolved: 1 })
    expect(first.fingerprint).toBe(second.fingerprint)
    expect(first.relations).toHaveLength(3)
  })
})
