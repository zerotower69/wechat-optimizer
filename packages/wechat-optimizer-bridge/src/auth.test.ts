import { expect, it } from 'vitest'
import { AuthorizationManager } from './auth'

it('allows local development to skip the session gate when explicitly disabled', () => {
  const auth = new AuthorizationManager({ projectRoot: '/tmp/project', enabled: false })

  expect(auth.verify(undefined)).toBe(true)
  expect(auth.status()).toEqual({ status: 'authorized', required: false })
})

it('issues one-time project-bound authorization sessions', () => {
  const auth = new AuthorizationManager({ projectRoot: '.', codeTtlMs: 1_000 })
  const pending = auth.request()
  const session = auth.confirm(pending.code, 'http://127.0.0.1:4173')
  expect(session && auth.verify(session.token, 'http://127.0.0.1:4173')).toBe(true)
  expect(auth.confirm(pending.code)).toBeUndefined()
})
