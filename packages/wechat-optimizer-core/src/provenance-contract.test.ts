import type { DependencyProvenanceReport } from './provenance-contract'
import { describe, expect, it } from 'vitest'

describe('provenance contract', () => {
  it('distinguishes exact, derived, and unresolved coverage', () => {
    const report: DependencyProvenanceReport = {
      schemaVersion: 1,
      graphRef: 'run-1',
      fingerprint: 'fp-1',
      relations: [],
      coverage: {
        sourceToBundle: { exact: 2, derived: 1, unresolved: 1 },
        bundleToArtifact: { exact: 1, derived: 1, unresolved: 0 },
        sourceToArtifact: { exact: 1, derived: 0, unresolved: 2 },
      },
    }
    expect(report.coverage.sourceToBundle.unresolved).toBe(1)
  })
})
