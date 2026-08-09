import { describe, expect, it } from 'vitest'
import { formatErrorDiagnostic, toRouteError } from './error'

describe('toRouteError', () => {
  it('maps bridge connection errors to structured route errors', () => {
    const error = toRouteError({ code: 'unauthorized', message: 'Bridge request failed (401).', status: 401 })
    expect(error).toEqual({ kind: 'unauthorized', message: 'Bridge request failed (401).', status: 401 })
  })

  it('detects refused connections from fetch failures', () => {
    const failure = new TypeError('fetch failed')
    ;(failure as Error & { cause?: unknown }).cause = { code: 'ECONNREFUSED' }
    expect(toRouteError(failure).kind).toBe('connection-refused')
  })

  it('falls back to network errors for unknown failures', () => {
    expect(toRouteError(new Error('boom')).kind).toBe('network')
  })
})

describe('formatErrorDiagnostic', () => {
  it('copies a diagnostic without tokens, absolute paths, or stack traces', () => {
    const text = formatErrorDiagnostic(
      { kind: 'unauthorized', message: 'Bearer abc123.secret-token was rejected for /Users/some/body/src/index.ts', status: 401 },
      'http://127.0.0.1:4173/secret/path',
    )
    expect(text).toContain('bridge: http://127.0.0.1:4173')
    expect(text).toContain('kind: unauthorized')
    expect(text).toContain('status: 401')
    expect(text).not.toContain('abc123.secret-token')
    expect(text).not.toContain('/Users/some')
    expect(text).not.toContain('/secret/path')
  })
})
