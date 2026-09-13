import { randomBytes } from 'node:crypto'

export interface AuthorizationOptions {
  projectRoot: string
  enabled?: boolean
  codeTtlMs?: number
  tokenTtlMs?: number
  maxAttempts?: number
}

export interface AuthorizationStatus {
  status: 'pending' | 'authorized' | 'revoked'
  required?: boolean
  expiresAt?: number
}

interface PendingCode { code: string, expiresAt: number, attempts: number }
interface Session { token: string, origin?: string, expiresAt: number }

export class AuthorizationManager {
  private readonly codeTtlMs: number
  private readonly tokenTtlMs: number
  private readonly maxAttempts: number
  private pending?: PendingCode
  private session?: Session

  constructor(private readonly options: AuthorizationOptions) {
    this.codeTtlMs = options.codeTtlMs ?? 5 * 60_000
    this.tokenTtlMs = options.tokenTtlMs ?? 30 * 60_000
    this.maxAttempts = options.maxAttempts ?? 5
  }

  request(): { status: 'pending', code: string, expiresAt: number } {
    const expiresAt = Date.now() + this.codeTtlMs
    const code = randomBytes(4).toString('hex').toUpperCase()
    this.pending = { code, expiresAt, attempts: 0 }
    this.session = undefined
    return { status: 'pending', code, expiresAt }
  }

  confirm(code: string, origin?: string): { token: string, expiresAt: number } | undefined {
    const pending = this.pending
    if (!pending || pending.expiresAt <= Date.now() || pending.attempts >= this.maxAttempts)
      return undefined
    pending.attempts += 1
    if (code !== pending.code)
      return undefined
    const expiresAt = Date.now() + this.tokenTtlMs
    const token = randomBytes(24).toString('base64url')
    this.pending = undefined
    this.session = { token, origin, expiresAt }
    return { token, expiresAt }
  }

  verify(token: string | undefined, origin?: string): boolean {
    if (this.options.enabled === false)
      return true
    const session = this.session
    if (!token || !session || session.expiresAt <= Date.now())
      return false
    return token === session.token && (!session.origin || !origin || session.origin === origin)
  }

  revoke(): void {
    this.pending = undefined
    this.session = undefined
  }

  status(): AuthorizationStatus {
    if (this.options.enabled === false)
      return { status: 'authorized', required: false }
    if (this.session && this.session.expiresAt > Date.now())
      return { status: 'authorized', expiresAt: this.session.expiresAt }
    if (this.pending && this.pending.expiresAt > Date.now())
      return { status: 'pending', expiresAt: this.pending.expiresAt }
    return { status: 'revoked' }
  }
}
