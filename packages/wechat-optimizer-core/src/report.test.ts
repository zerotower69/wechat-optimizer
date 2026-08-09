import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { createPackageSizeComparison, loadProjectReports, mergeAnalysisReport } from './report'

const fixtures: string[] = []
afterEach(() => fixtures.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true })))

it('normalizes before, plan, and after reports into one stage model', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-reports-'))
  fixtures.push(root)
  const cache = path.join(root, 'node_modules/.cache/zero-wechat-optimizer')
  fs.mkdirSync(cache, { recursive: true })
  fs.writeFileSync(path.join(cache, 'dependency-graph.after.json'), JSON.stringify({ nodes: [{}, {}], links: [{}] }))
  expect(loadProjectReports(root).stages.after?.summary.nodes).toBe(2)
})

it('ignores malformed decisions and compares WeChat package sizes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-reports-'))
  fixtures.push(root)
  const cache = path.join(root, 'node_modules/.cache/zero-wechat-optimizer')
  fs.mkdirSync(cache, { recursive: true })
  fs.writeFileSync(path.join(cache, 'strategy-decisions.json'), JSON.stringify({ unexpected: true }))
  fs.writeFileSync(path.join(cache, 'wechat-size.before.json'), JSON.stringify({
    totals: { size: 300, fileCount: 3 },
    packages: [{ root: 'main', size: 300, fileCount: 3 }],
  }))
  fs.writeFileSync(path.join(cache, 'wechat-size.after.json'), JSON.stringify({
    totals: { size: 200, fileCount: 2 },
    packages: [{ root: 'main', size: 200, fileCount: 2 }],
  }))

  const reports = loadProjectReports(root)

  expect(reports.decisions).toEqual([])
  expect(createPackageSizeComparison(reports)).toMatchObject({ totalDelta: -100, packages: [{ root: 'main', delta: -100 }] })
})

it('compares main, subpackages, and total sizes with measurement provenance', () => {
  const reports = {
    reportDir: 'cache',
    decisions: [],
    wechatBefore: {
      measurement: 'official' as const,
      totals: { size: 500, fileCount: 5 },
      packages: [
        { root: 'main', size: 300, fileCount: 3 },
        { root: 'features/a', size: 200, fileCount: 2 },
      ],
    },
    wechatAfter: {
      measurement: 'estimated' as const,
      totals: { size: 350, fileCount: 4 },
      packages: [
        { root: 'main', size: 250, fileCount: 2 },
        { root: 'features/a', size: 100, fileCount: 2 },
      ],
    },
  }

  expect(createPackageSizeComparison(reports)).toMatchObject({
    measurement: 'estimated',
    main: { delta: -50 },
    subpackages: [{ root: 'features/a', delta: -100 }],
    total: { delta: -150 },
  })
})

it('merges only complete analysis inputs and reports graph coverage', () => {
  const report = mergeAnalysisReport({
    projectDir: '/workspace/app',
    adapter: { id: 'uniapp-vite', confidence: 'high' },
    buildEnvironment: { node: '22.0.0', packageManager: 'pnpm' },
    fingerprint: { value: 'fingerprint' },
    effectiveConfig: { source: 'project', files: ['inspector.config.ts'] },
    before: { measurement: 'official', totals: { size: 100, fileCount: 2 }, packages: [{ root: 'main', size: 100, fileCount: 2 }] },
    after: { measurement: 'estimated', totals: { size: 80, fileCount: 1 }, packages: [{ root: 'main', size: 80, fileCount: 1 }] },
    graph: { nodes: [{ id: 'a' }, { id: 'b' }], links: [{ source: 'a', target: 'b' }] },
    decisions: [{ id: 'move-a', status: 'applied' }],
    diagnostics: [],
  })

  expect(report.schemaVersion).toBe(2)
  expect(report.measurement).toBe('estimated')
  expect(report.comparison.total.delta).toBe(-20)
  expect(report.graph.coverage).toEqual({ linkedNodes: 2, totalNodes: 2, ratio: 1 })
  expect(() => mergeAnalysisReport({} as Parameters<typeof mergeAnalysisReport>[0])).toThrow(/incomplete/i)
})
