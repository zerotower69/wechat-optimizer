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
})
