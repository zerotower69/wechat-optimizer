import { describe, expect, it } from 'vitest'
import { resolveInspectorRoute } from './router'

describe('inspector route guards', () => {
  it('does not allow a direct result-page URL without a fresh report', () => {
    expect(resolveInspectorRoute('/analysis', 'unknown')).toBe('/inspect')
    expect(resolveInspectorRoute('/analysis', 'stale')).toBe('/inspect')
    expect(resolveInspectorRoute('/analysis', 'failed')).toBe('/inspect')
  })

  it('redirects an active analysis to loading', () => {
    expect(resolveInspectorRoute('/analysis', 'running')).toBe('/loading')
  })

  it('allows the result target after a fresh report', () => {
    expect(resolveInspectorRoute('/analysis', 'fresh')).toBe('/analysis')
  })

  it('keeps inspection and loading routes reachable', () => {
    expect(resolveInspectorRoute('/inspect', 'unknown')).toBe('/inspect')
    expect(resolveInspectorRoute('/loading', 'running')).toBe('/loading')
  })
})
