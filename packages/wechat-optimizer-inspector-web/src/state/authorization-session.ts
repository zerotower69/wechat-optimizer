export interface AuthorizationStorage {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => unknown
  removeItem: (key: string) => unknown
}

export interface StoredAuthorizationSession {
  token: string
  expiresAt: number
}

const STORAGE_PREFIX = 'wechat-inspector.authorization.v1:'

export function saveAuthorizationSession(storage: AuthorizationStorage | undefined, baseUrl: string, session: StoredAuthorizationSession): void {
  if (!storage)
    return
  try {
    storage.setItem(storageKey(baseUrl), JSON.stringify(session))
  }
  catch {}
}

export function loadAuthorizationSession(storage: AuthorizationStorage | undefined, baseUrl: string, now = Date.now()): StoredAuthorizationSession | undefined {
  if (!storage)
    return undefined
  try {
    const raw = storage.getItem(storageKey(baseUrl))
    if (!raw)
      return undefined
    const session = JSON.parse(raw) as Partial<StoredAuthorizationSession>
    if (typeof session.token !== 'string' || !session.token || typeof session.expiresAt !== 'number' || !Number.isFinite(session.expiresAt) || session.expiresAt <= now) {
      clearAuthorizationSession(storage, baseUrl)
      return undefined
    }
    return { token: session.token, expiresAt: session.expiresAt }
  }
  catch {
    clearAuthorizationSession(storage, baseUrl)
    return undefined
  }
}

export function clearAuthorizationSession(storage: AuthorizationStorage | undefined, baseUrl: string): void {
  if (!storage)
    return
  try {
    storage.removeItem(storageKey(baseUrl))
  }
  catch {}
}

function storageKey(baseUrl: string): string {
  return `${STORAGE_PREFIX}${encodeURIComponent(baseUrl)}`
}
