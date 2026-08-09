import { describe, expect, it } from 'vitest'
import { resolveRoute, resolveRouteState } from './router'

describe('resolveRoute', () => {
  it('starts at home after a successful bridge connection', () => {
    expect(resolveRoute({ connection: 'connected' })).toBe('/')
  })

  it('navigates to error when the bridge connection fails', () => {
    expect(resolveRoute({ connection: 'failed', error: { kind: 'connection-refused', message: 'refused' } })).toBe('/error')
  })

  it('opens analysis only after the project manifest is available', () => {
    expect(resolveRoute({ connection: 'connected', manifest: true, intent: '/analysis' })).toBe('/analysis')
  })

  it('keeps analysis intent on home until the manifest loads', () => {
    expect(resolveRoute({ connection: 'connected', manifest: false, intent: '/analysis' })).toBe('/')
  })

  it('stays on home while reconnecting', () => {
    expect(resolveRoute({ connection: 'reconnecting' })).toBe('/')
  })

  it('provides a default structured error when the connection fails without one', () => {
    const resolved = resolveRouteState({ connection: 'failed' })
    expect(resolved.route).toBe('/error')
    expect(resolved.error?.kind).toBe('network')
  })
})
