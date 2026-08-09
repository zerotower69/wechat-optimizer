import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { createPackageSizeComparison, loadProjectReports } from './report'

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
