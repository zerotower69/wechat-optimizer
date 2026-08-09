import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createPackageSizeComparison, createVisualizationModel, findCrossSubpackageReferences, loadOptimizerReports, summarizeOptimizerReports } from './report'

const temporaryDirectories: string[] = []

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

describe('summarizeOptimizerReports', () => {
  it('summarizes every available report stage and decisions', () => {
    const reportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-optimizer-inspector-'))
    temporaryDirectories.push(reportDir)
    const cacheDir = path.join(reportDir, 'node_modules/.cache/zero-wechat-optimizer')
    fs.mkdirSync(cacheDir, { recursive: true })
    fs.writeFileSync(path.join(cacheDir, 'dependency-graph.before.json'), JSON.stringify({ nodes: [{}], links: [{}, {}] }))
    fs.writeFileSync(path.join(cacheDir, 'dependency-graph.plan.json'), JSON.stringify({ nodes: [{}, {}], links: [{}], placements: { a: {} } }))
    fs.writeFileSync(path.join(cacheDir, 'dependency-graph.after.json'), JSON.stringify({ nodes: [{}], links: [{}], diagnostics: [{}, {}] }))
    fs.writeFileSync(path.join(cacheDir, 'strategy-decisions.json'), JSON.stringify([{}, {}, {}]))

    expect(summarizeOptimizerReports(loadOptimizerReports(reportDir))).toMatchObject({
      decisions: 3,
      stages: {
        before: { nodes: 1, links: 2, placements: 0, diagnostics: 0 },
        plan: { nodes: 2, links: 1, placements: 1, diagnostics: 0 },
        after: { nodes: 1, links: 1, placements: 0, diagnostics: 2 },
      },
    })
  })
})

describe('createVisualizationModel', () => {
  it('normalizes graph nodes, links, duplicate packages, and cross-subpackage references', () => {
    const reportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-optimizer-model-'))
    temporaryDirectories.push(reportDir)
    const cacheDir = path.join(reportDir, 'node_modules/.cache/zero-wechat-optimizer')
    fs.mkdirSync(cacheDir, { recursive: true })
    fs.writeFileSync(path.join(cacheDir, 'dependency-graph.after.json'), JSON.stringify({
      stage: 'after',
      nodes: [
        { id: 'main.js', scope: 'main' },
        { id: 'pages-a/vendor.js', scope: 'node-modules', nodeModulePackage: 'pkg-a', subpackageRoot: 'pages-a' },
        { id: 'pages-b/vendor.js', scope: 'node-modules', nodeModulePackage: 'pkg-a', subpackageRoot: 'pages-b' },
      ],
      links: [{ source: 'main.js', target: 'pages-a/vendor.js', type: 'static', referenceType: 'require' }],
      diagnostics: [],
    }))

    const reports = loadOptimizerReports(reportDir)
    const model = createVisualizationModel(reports)
    expect(model.stages.after?.summary.duplicatePackages).toBe(1)
    expect(model.moduleIndexes.after).toMatchObject({
      packages: {
        'main': expect.anything(),
        'pages-a': expect.anything(),
        'pages-b': expect.anything(),
      },
      modulesById: {
        'main.js': expect.objectContaining({ packageRoot: 'main' }),
        'pages-a/vendor.js': expect.objectContaining({ packageRoot: 'pages-a' }),
      },
    })
    expect(() => JSON.stringify(model)).not.toThrow()
    expect(findCrossSubpackageReferences(reports)).toEqual([{
      source: 'main.js',
      target: 'pages-a/vendor.js',
      sourceSubpackage: undefined,
      targetSubpackage: 'pages-a',
      type: 'static',
      referenceType: 'require',
      request: undefined,
    }])
  })
})

describe('createPackageSizeComparison', () => {
  it('compares baseline and optimized package sizes by package root', () => {
    const reportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-optimizer-size-'))
    temporaryDirectories.push(reportDir)
    const cacheDir = path.join(reportDir, 'node_modules/.cache/zero-wechat-optimizer')
    fs.mkdirSync(cacheDir, { recursive: true })
    fs.writeFileSync(path.join(cacheDir, 'wechat-size.before.json'), JSON.stringify({
      totals: { size: 300, fileCount: 3 },
      packages: [
        { root: 'main', size: 200, fileCount: 2 },
        { root: 'pages-client', size: 100, fileCount: 1 },
      ],
    }))
    fs.writeFileSync(path.join(cacheDir, 'wechat-size.after.json'), JSON.stringify({
      totals: { size: 250, fileCount: 4 },
      packages: [
        { root: 'main', size: 80, fileCount: 1 },
        { root: 'pages-client', size: 100, fileCount: 1 },
        { root: 'pages-feature', size: 70, fileCount: 2 },
      ],
    }))

    const comparison = createPackageSizeComparison(loadOptimizerReports(reportDir))

    expect(comparison).toMatchObject({
      baselineTotalSize: 300,
      optimizedTotalSize: 250,
      totalDelta: -50,
      baselineFileCount: 3,
      optimizedFileCount: 4,
      packages: [
        { root: 'main', baselineSize: 200, optimizedSize: 80, delta: -120 },
        { root: 'pages-client', baselineSize: 100, optimizedSize: 100, delta: 0 },
        { root: 'pages-feature', baselineSize: 0, optimizedSize: 70, delta: 70 },
      ],
    })
  })
})
