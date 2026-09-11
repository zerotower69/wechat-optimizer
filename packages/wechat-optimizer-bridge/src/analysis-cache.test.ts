import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AnalysisCache } from './analysis-cache'

const temporaryRoots: string[] = []

afterEach(() => {
  for (const root of temporaryRoots.splice(0))
    fs.rmSync(root, { recursive: true, force: true })
})

function createRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-task4-'))
  temporaryRoots.push(root)
  return root
}

describe('analysisCache', () => {
  it('publishes all run files and current.json atomically', () => {
    const cache = new AnalysisCache(createRoot())
    const report = { taskId: 'task-1', value: 'complete' }

    cache.publish({
      taskId: 'task-1',
      fingerprint: 'fp-1',
      report,
      files: {
        'analysis-manifest.json': { taskId: 'task-1', fingerprint: 'fp-1' },
        'wechat-size.before.json': { total: 10 },
        'wechat-size.after.json': { total: 8 },
        'dependency-graph.before.json': { nodes: [] },
        'dependency-graph.after.json': { nodes: [] },
        'strategy-decisions.json': [],
        'analysis-report.json': report,
      },
    })

    expect(cache.loadCurrent()).toMatchObject({ taskId: 'task-1', fingerprint: 'fp-1' })
    expect(fs.existsSync(path.join(cache.runDirectory('task-1'), 'analysis-report.json'))).toBe(true)
    expect(cache.getStatus('fp-1').status).toBe('fresh')
    expect(cache.getStatus('fp-2').status).toBe('stale')
  })

  it('keeps the old current pointer when a run fails or is cancelled', () => {
    const root = createRoot()
    const cache = new AnalysisCache(root)
    cache.publish({ taskId: 'old', fingerprint: 'old-fp', report: { taskId: 'old' }, files: { 'analysis-report.json': { taskId: 'old' } } })

    cache.abortRun('new', 'failed')

    expect(cache.loadCurrent()).toMatchObject({ taskId: 'old', fingerprint: 'old-fp' })
    expect(fs.existsSync(path.join(root, 'node_modules/.cache/zero-wechat-optimizer/runs/new'))).toBe(false)
  })

  it('keeps the old current pointer when publishing a failed run', () => {
    const cache = new AnalysisCache(createRoot())
    cache.publish({ taskId: 'old', fingerprint: 'old-fp', report: { taskId: 'old' }, files: {} })

    expect(() => cache.publish({ taskId: 'new', fingerprint: 'new-fp', report: {}, files: { '../invalid.json': {} } })).toThrow(/invalid/i)
    expect(cache.loadCurrent()).toMatchObject({ taskId: 'old', fingerprint: 'old-fp' })
  })

  it('does not destroy the current run when replacing the same task id fails', () => {
    const root = createRoot()
    const cache = new AnalysisCache(root)
    cache.publish({ taskId: 'same', fingerprint: 'old-fp', report: { version: 'old' }, files: {} })

    expect(() => cache.publish({ taskId: 'same', fingerprint: 'new-fp', report: { version: 'new' }, files: { '../invalid.json': {} } })).toThrow(/invalid/i)
    expect(cache.loadCurrent()).toMatchObject({ taskId: 'same', fingerprint: 'old-fp' })
    expect(JSON.parse(fs.readFileSync(path.join(cache.runDirectory('same'), 'analysis-report.json'), 'utf8'))).toEqual({ version: 'old' })
  })

  it('reports unknown after restart when no fingerprint can prove consistency', () => {
    const cache = new AnalysisCache(createRoot())
    cache.publish({ taskId: 'task-1', fingerprint: 'fp-1', report: {}, files: {} })

    expect(cache.getStatus().status).toBe('unknown')
  })

  it('does not promote an older report over the current pointer', () => {
    const cache = new AnalysisCache(createRoot())
    cache.publish({ taskId: 'new', fingerprint: 'new-fp', report: { generatedAt: '2026-09-12T10:00:00.000Z' }, files: {} })
    cache.publish({ taskId: 'old', fingerprint: 'old-fp', report: { generatedAt: '2026-09-12T09:00:00.000Z' }, files: {} })

    expect(cache.loadCurrent()).toMatchObject({ taskId: 'new', fingerprint: 'new-fp' })
    expect(fs.existsSync(path.join(cache.runDirectory('old'), 'analysis-report.json'))).toBe(true)
  })
})
