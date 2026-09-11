import type { DependencyProvenanceReport, ProvenanceCoverageMetric, SourceDependencyGraph } from '@kaitow/wechat-optimizer-core'
import type { ArtifactDependencyGraphSnapshot } from './artifact-dependency-graph'
import type { StaticDependencyGraphSnapshot } from './static-dependency-graph'
import { createHash } from 'node:crypto'

export function buildDependencyProvenanceReport(
  source: SourceDependencyGraph,
  bundle: StaticDependencyGraphSnapshot,
  artifact: ArtifactDependencyGraphSnapshot,
): DependencyProvenanceReport {
  const relations: DependencyProvenanceReport['relations'][number][] = []
  const bundleIds = new Set(bundle.nodes.map(node => normalize(node.normalizedId)))
  const artifactIds = new Set(artifact.nodes.map(node => normalize(node.id)))
  const sourceToBundle = coverage(source.nodes.map(node => node.id), bundleIds, 'source', 'bundle', relations)
  const bundleToArtifact = coverage(bundle.nodes.map(node => node.normalizedId), artifactIds, 'bundle', 'artifact', relations)
  const sourceToArtifact = coverage(source.nodes.map(node => node.id), artifactIds, 'source', 'artifact', relations)
  const fingerprint = createHash('sha256').update(JSON.stringify({ source: source.fingerprint, bundle, artifact })).digest('hex')
  return {
    schemaVersion: 1,
    graphRef: `layered:${source.stage}`,
    fingerprint,
    relations,
    coverage: { sourceToBundle, bundleToArtifact, sourceToArtifact },
  }
}

function coverage(
  sources: readonly string[],
  targets: ReadonlySet<string>,
  sourceLayer: 'source' | 'bundle',
  targetLayer: 'bundle' | 'artifact',
  relations: DependencyProvenanceReport['relations'][number][],
): ProvenanceCoverageMetric {
  let exact = 0
  let derived = 0
  let unresolved = 0
  for (const source of sources) {
    const normalized = normalize(source)
    const exactMatch = targets.has(normalized)
    const derivedMatch = !exactMatch && [...targets].some(target => target.endsWith(`/${normalized}`))
    if (exactMatch || derivedMatch) {
      exactMatch ? exact++ : derived++
      const target = exactMatch ? normalized : [...targets].find(value => value.endsWith(`/${normalized}`))!
      relations.push({
        id: `${sourceLayer}:${source}->${targetLayer}:${target}`,
        sourceLayer,
        sourceId: source,
        targetLayer,
        targetId: target,
        confidence: exactMatch ? 'exact' : 'derived',
        reason: sourceLayer === 'source' && targetLayer === 'bundle' ? 'module-id' : 'uni-output-convention',
      })
    }
    else {
      unresolved++
    }
  }
  return { exact, derived, unresolved }
}

function normalize(value: string): string {
  return value.replace(/\\/g, '/').split('?')[0].replace(/^\0/, '')
}
