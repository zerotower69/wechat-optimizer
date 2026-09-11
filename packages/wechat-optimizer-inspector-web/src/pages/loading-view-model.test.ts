import { describe, expect, it } from 'vitest'
import { createLoadingViewModel, selectAnalysisLogs } from './loading-view-model'

describe('loading view model', () => {
  it('shows completed progress before the active stage', () => {
    const view = createLoadingViewModel('running', {
      status: 'running',
      states: ['detect', 'build:baseline'],
    })

    expect(view.completedCount).toBe(1)
    expect(view.progress).toBe(14)
    expect(view.currentLabel).toBe('构建基线')
    expect(view.stages.map(stage => stage.state)).toEqual(['complete', 'active', 'pending', 'pending', 'pending', 'pending', 'pending'])
    expect(view.showOverview).toBe(false)
  })

  it('marks every stage complete for a fresh published report', () => {
    const view = createLoadingViewModel('fresh', { status: 'succeeded', states: ['publish'] })

    expect(view.completedCount).toBe(7)
    expect(view.progress).toBe(100)
    expect(view.title).toBe('分析报告已生成')
    expect(view.stages.every(stage => stage.state === 'complete')).toBe(true)
    expect(view.showOverview).toBe(true)
    expect(view.showRetry).toBe(false)
  })

  it('does not present a succeeded task as a published report until the cache is fresh', () => {
    const view = createLoadingViewModel('unknown', { status: 'succeeded', states: ['publish'] })

    expect(view.showOverview).toBe(false)
    expect(view.progress).not.toBe(100)
    expect(view.title).toBe('正在生成分析报告')
  })

  it('marks the active stage failed without unlocking the overview', () => {
    const view = createLoadingViewModel('failed', {
      status: 'failed',
      states: ['detect', 'build:baseline', 'measure:baseline'],
    })

    expect(view.completedCount).toBe(2)
    expect(view.progress).toBe(29)
    expect(view.stages[2]?.state).toBe('failed')
    expect(view.title).toBe('分析未完成')
    expect(view.showOverview).toBe(false)
    expect(view.showRetry).toBe(true)
  })

  it('keeps compiler error context visible after npm lifecycle noise', () => {
    const logs = [
      ...Array.from({ length: 20 }, (_, index) => ({ message: `warning ${index}` })),
      { message: 'ERROR Failed to compile with 2 errors' },
      { message: 'Syntax Error: TypeError: token.type.endsWith is not a function' },
      { message: 'ValidationError: options has an unknown property \'additionalData\'.' },
      ...Array.from({ length: 18 }, (_, index) => ({ message: `npm ERR! lifecycle ${index}` })),
    ]

    const visible = selectAnalysisLogs(logs, true)

    expect(visible[0]?.message).toContain('Failed to compile')
    expect(visible.some(log => String(log.message).includes('additionalData'))).toBe(true)
  })

  it('keeps a concise tail while analysis is running', () => {
    const logs = Array.from({ length: 20 }, (_, index) => ({ message: `log ${index}` }))

    expect(selectAnalysisLogs(logs, false)).toEqual(logs.slice(-12))
  })
})
