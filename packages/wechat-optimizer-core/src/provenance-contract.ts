export type GraphLayer = 'source' | 'bundle' | 'artifact'
export type ProvenanceConfidence = 'exact' | 'derived'

export interface DependencyProvenanceRelation {
  readonly id: string
  readonly sourceLayer: 'source' | 'bundle'
  readonly sourceId: string
  readonly targetLayer: 'bundle' | 'artifact'
  readonly targetId: string
  readonly confidence: ProvenanceConfidence
  readonly reason: 'module-id' | 'sfc-query' | 'virtual-payload' | 'chunk-modules' | 'asset-emission' | 'uni-output-convention'
}

export interface ProvenanceCoverageMetric {
  readonly exact: number
  readonly derived: number
  readonly unresolved: number
}

export interface ProvenanceCoverage {
  readonly sourceToBundle: ProvenanceCoverageMetric
  readonly bundleToArtifact: ProvenanceCoverageMetric
  readonly sourceToArtifact: ProvenanceCoverageMetric
}

export interface DependencyProvenanceReport {
  readonly schemaVersion: 1
  readonly graphRef: string
  readonly fingerprint: string
  readonly relations: readonly DependencyProvenanceRelation[]
  readonly coverage: ProvenanceCoverage
}
