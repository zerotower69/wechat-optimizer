import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { emitOptimizationReports } from './optimization-report'

const directories: string[] = []
afterEach(() => directories.splice(0).forEach(directory => fs.rmSync(directory, { recursive: true, force: true })))

describe('emitOptimizationReports', () => {
  it('writes enabled reports to the fixed optimizer cache directory', () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'optimizer-report-'))
    directories.push(rootDir)
    emitOptimizationReports({
      rootDir,
      options: { graph: { before: true, plan: true, after: true }, decisions: true },
      stages: { before: { stage: 'before', nodes: [], links: [] }, plan: { stage: 'plan', nodes: [], links: [] }, after: { stage: 'after', nodes: [], links: [] } },
      decisions: [],
    })
    const cache = path.join(rootDir, 'node_modules/.cache/zero-wechat-optimizer')
    expect(fs.existsSync(path.join(cache, 'dependency-graph.before.json'))).toBe(true)
    expect(fs.existsSync(path.join(cache, 'dependency-graph.plan.json'))).toBe(true)
    expect(fs.existsSync(path.join(cache, 'dependency-graph.after.json'))).toBe(true)
    expect(fs.existsSync(path.join(cache, 'strategy-decisions.json'))).toBe(true)
  })

  it('writes the optional source graph report without changing legacy stages', () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'optimizer-source-report-'))
    directories.push(rootDir)
    const sourceGraph = {
      schemaVersion: 1 as const,
      stage: 'before' as const,
      nodes: [],
      relations: [],
      fingerprint: 'fixture',
      diagnostics: [],
    }
    emitOptimizationReports({
      rootDir,
      options: { graph: { source: true } },
      sourceGraph,
      decisions: [],
    })
    expect(JSON.parse(fs.readFileSync(path.join(rootDir, 'node_modules/.cache/zero-wechat-optimizer/dependency-graph.source.json'), 'utf8'))).toEqual(sourceGraph)
  })

  it('writes the artifact graph through its dedicated optional report', () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'optimizer-artifact-report-'))
    const artifact = { schemaVersion: 1, stage: 'final', nodes: [], links: [], diagnostics: [], packagePaths: {}, dependencies: {} } as const
    emitOptimizationReports({
      rootDir,
      options: { graph: { artifact: true } },
      stages: { after: artifact },
      decisions: [],
    })
    expect(JSON.parse(fs.readFileSync(path.join(rootDir, 'node_modules/.cache/zero-wechat-optimizer/dependency-graph.artifact.json'), 'utf8'))).toEqual(artifact)
  })

  it('emits and writes provenance when supplied by the build pipeline', () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'optimizer-provenance-report-'))
    const provenance = {
      schemaVersion: 1,
      graphRef: 'layered:after',
      fingerprint: 'fp-provenance',
      relations: [],
      coverage: {
        sourceToBundle: { exact: 1, derived: 0, unresolved: 0 },
        bundleToArtifact: { exact: 1, derived: 0, unresolved: 0 },
        sourceToArtifact: { exact: 1, derived: 0, unresolved: 0 },
      },
    } as const
    let callbackValue: unknown
    emitOptimizationReports({
      rootDir,
      options: { graph: { artifact: true }, onProvenance: (value) => { callbackValue = value } },
      provenance,
      decisions: [],
    })
    expect(callbackValue).toEqual(provenance)
    expect(JSON.parse(fs.readFileSync(path.join(rootDir, 'node_modules/.cache/zero-wechat-optimizer/dependency-provenance.json'), 'utf8'))).toEqual(provenance)
  })
})
