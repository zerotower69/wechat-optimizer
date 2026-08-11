import { describe, expect, it } from 'vitest'
import { createMemoryHistory } from 'vue-router'
import { createAppRouter, resolveInspectorRoute } from './router'

describe('inspector route guards', () => {
  it('returns an installable router instance', () => {
    const router = createAppRouter(createMemoryHistory())

    expect(router).toMatchObject({
      install: expect.any(Function),
      beforeEach: expect.any(Function),
      push: expect.any(Function),
      currentRoute: expect.objectContaining({ value: expect.any(Object) }),
    })
  })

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

  it('registers dependency management outside the analysis freshness gate', () => {
    const router = createAppRouter(createMemoryHistory())
    const route = router.getRoutes().find(item => item.path === '/dependencies')
    expect(route?.meta.requiresFresh).not.toBe(true)
  })

  it('registers build settings as an independent route outside the analysis freshness gate', () => {
    const router = createAppRouter(createMemoryHistory())
    const route = router.getRoutes().find(item => item.path === '/settings')
    expect(route?.name).toBe('settings')
    expect(route?.meta.requiresFresh).not.toBe(true)
  })
})
