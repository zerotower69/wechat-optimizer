import { describe, expect, it } from 'vitest'
import { clearAuthorizationSession, loadAuthorizationSession, saveAuthorizationSession } from './authorization-session'

function createStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  }
}

describe('authorization session storage', () => {
  it('restores an unexpired token for the same Bridge origin', () => {
    const storage = createStorage()
    saveAuthorizationSession(storage, 'http://127.0.0.1:4173', { token: 'session-token', expiresAt: 2_000 })
    expect(loadAuthorizationSession(storage, 'http://127.0.0.1:4173', 1_000)).toEqual({ token: 'session-token', expiresAt: 2_000 })
    expect(loadAuthorizationSession(storage, 'http://127.0.0.1:4174', 1_000)).toBeUndefined()
  })

  it('removes expired and explicitly cleared sessions', () => {
    const storage = createStorage()
    saveAuthorizationSession(storage, 'http://127.0.0.1:4173', { token: 'expired-token', expiresAt: 1_000 })
    expect(loadAuthorizationSession(storage, 'http://127.0.0.1:4173', 1_000)).toBeUndefined()
    saveAuthorizationSession(storage, 'http://127.0.0.1:4173', { token: 'active-token', expiresAt: 2_000 })
    clearAuthorizationSession(storage, 'http://127.0.0.1:4173')
    expect(loadAuthorizationSession(storage, 'http://127.0.0.1:4173', 1_000)).toBeUndefined()
  })
})
