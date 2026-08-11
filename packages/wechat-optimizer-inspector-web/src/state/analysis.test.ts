import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ANALYSIS_STAGES,
  createAnalysisStore,
  getAnalysisRoute,
  hasUnlockedAnalysis,
  normalizeAnalysisStatus,
} from './analysis'

describe('analysis state', () => {
  beforeEach(() => {
    const values = new Map<string, string>()
    vi.stubGlobal('window', {
      sessionStorage: {
        clear: () => values.clear(),
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
      },
    })
    window.sessionStorage.clear()
  })

  it('maps queued and running tasks to the loading route', () => {
    expect(normalizeAnalysisStatus({ task: { status: 'queued' }, cache: { status: 'unknown' } })).toBe('running')
    expect(getAnalysisRoute('running', '/analysis')).toBe('/loading')
  })

  it('unlocks the original target only for a fresh report', () => {
    const store = createAnalysisStore()
    store.setOriginalTarget('/analysis')
    store.setStatus('fresh')
    expect(getAnalysisRoute(store.state.status, store.state.originalTarget)).toBe('/analysis')
  })

  it('sends stale, failed, and unknown reports back to inspection', () => {
    for (const status of ['stale', 'failed', 'unknown'] as const)
      expect(getAnalysisRoute(status, '/analysis')).toBe('/inspect')
  })

  it('unlocks result navigation only after a fresh report is published', () => {
    expect(hasUnlockedAnalysis('fresh')).toBe(true)
    for (const status of ['unknown', 'running', 'stale', 'failed'] as const)
      expect(hasUnlockedAnalysis(status)).toBe(false)
  })

  it('persists the status and target for a browser refresh', () => {
    const first = createAnalysisStore()
    first.setOriginalTarget('/analysis')
    first.setStatus('fresh')

    const second = createAnalysisStore()
    expect(second.state.status).toBe('fresh')
    expect(second.state.originalTarget).toBe('/analysis')
  })

  it('exposes exactly seven visual analysis stages', () => {
    expect(ANALYSIS_STAGES).toHaveLength(7)
    expect(ANALYSIS_STAGES.map(stage => stage.id)).toEqual([
      'inspect',
      'baseline-build',
      'baseline-measure',
      'optimized-build',
      'optimized-measure',
      'merge',
      'publish',
    ])
  })
})
