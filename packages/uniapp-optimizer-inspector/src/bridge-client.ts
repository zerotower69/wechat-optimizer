export interface BridgeClientOptions { baseUrl: string; token?: string; fetch?: typeof globalThis.fetch }
export interface BridgeConnectionError { code: 'network' | 'unauthorized' | 'bridge-error'; message: string; status?: number }

export class BridgeClient {
  private token?: string
  private readonly fetcher: typeof globalThis.fetch
  readonly baseUrl: string
  constructor(options: BridgeClientOptions) { this.baseUrl = options.baseUrl.replace(/\/$/, ''); this.token = options.token; this.fetcher = options.fetch ?? globalThis.fetch }
  setToken(token: string | undefined) { this.token = token }
  async health() { return this.get('/api/health', false) }
  async manifest() { return this.get('/api/project/manifest', false) }
  async summary() { return this.get('/api/report/summary', false) }
  async stage(stage: 'before' | 'plan' | 'after') { return this.get(`/api/report/stage/${stage}`, false) }
  async source(nodeId: string) { return this.get(`/api/source/resolve?nodeId=${encodeURIComponent(nodeId)}`, true) }
  async authorize(code: string) { const response = await this.request('/api/authorization/confirm', { method: 'POST', body: JSON.stringify({ code }) }, false); const value = await response.json() as { token?: string }; this.token = value.token; return value }
  private async get(path: string, secured: boolean) { const response = await this.request(path, {}, secured); return response.json() }
  private async request(path: string, init: RequestInit, secured: boolean): Promise<Response> { try { const response = await this.fetcher(`${this.baseUrl}${path}`, { ...init, headers: { ...(init.headers ?? {}), ...(secured && this.token ? { Authorization: `Bearer ${this.token}` } : {}), 'Content-Type': 'application/json' } }); if (!response.ok) throw { code: response.status === 401 ? 'unauthorized' : 'bridge-error', message: `Bridge request failed (${response.status}).`, status: response.status } satisfies BridgeConnectionError; return response } catch (error) { if (isBridgeError(error)) throw error; throw { code: 'network', message: error instanceof Error ? error.message : 'Bridge is unreachable.' } satisfies BridgeConnectionError } }
}
function isBridgeError(value: unknown): value is BridgeConnectionError { return !!value && typeof value === 'object' && 'code' in value && 'message' in value }
