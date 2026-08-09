import type { IncomingMessage, ServerResponse } from 'node:http'
import { createDiagnostics, loadInspectorConfig, loadOptimizerReports, readProjectManifest, readSourceFile, resolveSourceLocation, SourceAccessError } from '@zero/uniapp-optimizer-core'
import { AuthorizationManager } from './auth'

export interface BridgeHttpOptions {
  root: string
  auth: AuthorizationManager
  allowedOrigins?: readonly string[]
  source?: { allowRead?: readonly string[]; allowOpen?: boolean; maxFileSize?: number }
}

export function createBridgeHttpHandler(options: BridgeHttpOptions) {
  const allowedOrigins = options.allowedOrigins ?? ['http://localhost:*', 'http://127.0.0.1:*']
  return (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? '/', 'http://bridge.local')
    const origin = request.headers.origin
    if (origin && !isAllowedOrigin(origin, allowedOrigins)) return sendJson(response, 403, { error: 'origin-not-allowed' })
    if (origin) response.setHeader('Access-Control-Allow-Origin', origin)
    response.setHeader('Vary', 'Origin')
    response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
    if (request.method === 'OPTIONS') return response.writeHead(204).end()
    const authorized = options.auth.verify(readBearerToken(request.headers.authorization), origin)
    const requireAuthorization = () => {
      if (authorized) return true
      sendJson(response, 401, { error: 'authorization-required' })
      return false
    }

    if (request.method === 'GET' && url.pathname === '/api/health') return sendJson(response, 200, { service: 'zero-uniapp-bridge', protocolVersion: '1', authorization: options.auth.status(), capabilities: ['project', 'report', 'source'] })
    if (request.method === 'GET' && url.pathname === '/api/authorization/status') return sendJson(response, 200, options.auth.status())
    if (request.method === 'POST' && url.pathname === '/api/authorization/request') {
      const pending = options.auth.request()
      return sendJson(response, 200, { status: pending.status, expiresAt: pending.expiresAt, code: pending.code })
    }
    if (request.method === 'POST' && url.pathname === '/api/authorization/confirm') return readBody(request).then(({ code }) => {
      const session = options.auth.confirm(typeof code === 'string' ? code : '', origin)
      return session ? sendJson(response, 200, { status: 'authorized', ...session }) : sendJson(response, 401, { error: 'invalid-authorization-code' })
    })
    if (request.method === 'POST' && url.pathname === '/api/authorization/revoke') { options.auth.revoke(); return sendJson(response, 200, { status: 'revoked' }) }
    if (request.method === 'GET' && url.pathname === '/api/project/manifest') {
      const manifest = readProjectManifest(options.root)
      return sendJson(response, 200, { ...manifest, project: { ...manifest.project, root: '.' }, authorization: options.auth.status() })
    }
    if (request.method === 'GET' && url.pathname === '/api/report/summary') {
      const reports = loadOptimizerReports(options.root)
      const stages = (['before', 'plan', 'after'] as const).filter(stage => reports[stage])
      return sendJson(response, 200, { stages, decisions: reports.decisions, wechat: Boolean(reports.wechatAfter) })
    }
    if (request.method === 'GET' && url.pathname.startsWith('/api/report/stage/')) {
      const stage = url.pathname.slice('/api/report/stage/'.length)
      if (!['before', 'plan', 'after'].includes(stage)) return sendJson(response, 404, { error: 'report-stage-not-found' })
      const report = loadOptimizerReports(options.root)[stage as 'before' | 'plan' | 'after']
      return report ? sendJson(response, 200, report) : sendJson(response, 404, { error: 'report-stage-not-found' })
    }
    if (request.method === 'GET' && url.pathname === '/api/diagnostics') {
      const reports = loadOptimizerReports(options.root)
      return sendJson(response, 200, createDiagnostics((reports.after?.diagnostics ?? []).flatMap((item) => typeof item === 'object' && item ? [{ kind: 'report', context: item as Record<string, unknown> }] : [])))
    }
    if (request.method === 'GET' && url.pathname === '/api/config') {
      if (!requireAuthorization()) return
      const config = loadInspectorConfig({ root: options.root })
      return sendJson(response, 200, { source: config.source, diagnostics: config.diagnostics, config: sanitize(config.config) })
    }
    if (request.method === 'GET' && url.pathname === '/api/source/resolve') {
      if (!requireAuthorization()) return
      return sendJson(response, 200, resolveSourceLocation({ root: options.root, nodeId: url.searchParams.get('nodeId') ?? '', allowRead: options.source?.allowRead }))
    }
    if (request.method === 'GET' && url.pathname === '/api/source/read') {
      if (!requireAuthorization()) return
      try {
        return sendJson(response, 200, readSourceFile({ root: options.root, path: url.searchParams.get('path') ?? '', startLine: toNumber(url.searchParams.get('startLine')), endLine: toNumber(url.searchParams.get('endLine')), allowRead: options.source?.allowRead, maxFileSize: options.source?.maxFileSize }))
      }
      catch (error) { return sendJson(response, error instanceof SourceAccessError ? error.statusCode : 400, { error: error instanceof Error ? error.message : String(error) }) }
    }
    return sendJson(response, 404, { error: 'not-found' })
  }
}

function sendJson(response: ServerResponse, status: number, body: unknown) { response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); response.end(JSON.stringify(body)) }
function readBearerToken(value: string | undefined) { return value?.startsWith('Bearer ') ? value.slice(7) : undefined }
function toNumber(value: string | null) { return value && Number.isFinite(Number(value)) ? Number(value) : undefined }
function isAllowedOrigin(origin: string, patterns: readonly string[]) { return patterns.some((pattern) => new RegExp(`^${pattern.replace(/[|\\{}()[\]^$+?.]/g, '\\$&').replaceAll('*', '.*')}$`).test(origin)) }
async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> { const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(Buffer.from(chunk)); try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown> } catch { return {} } }
function sanitize(value: unknown): unknown { if (Array.isArray(value)) return value.map(sanitize); if (!value || typeof value !== 'object') return value; return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [/(token|password|secret|private|env)/i.test(key) ? '[REDACTED]' : key, sanitize(item)])) }
