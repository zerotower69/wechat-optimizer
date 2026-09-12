import type { AnalysisPlan, FetchLike, NormalizedStrategyDecision, OptimizerReports, ProjectNodeRuntime, WechatSizeAnalysis } from '@kaitow/wechat-optimizer-core'
import type { EventEmitter } from 'node:events'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AnalysisManager } from './analysis-orchestrator'
import type { AuthorizationManager } from './auth'
import type { DependencyInstallRunner } from './dependency-service'
import type { EditorSpawn } from './editor'
import { Buffer } from 'node:buffer'
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { createDiagnostics, createLayeredGraphQueryService, createPackageSizeComparison, createVisualizationStage, describeProjectPackage, loadInspectorConfig, loadOptimizerReports, normalizeStrategyDecision, readMcpHeartbeatStatus, readProjectManifest, readSourceFile, resolveSourceLocation, sanitizeConfigValue, SourceAccessError, summarizeOptimizerReports } from '@kaitow/wechat-optimizer-core'
import { DependencyService, DependencyServiceError } from './dependency-service'
import { EditorOpenError, openInEditor } from './editor'
import { configureNodeRuntime, inspectNodeRuntime, NodeRuntimeServiceError } from './node-runtime-service'
import { ensureInspectorConfig, inspectArtifactPreview, inspectProject } from './project-inspection'
import { serveWebAsset } from './web'

export interface BridgeHttpOptions {
  root: string
  auth: AuthorizationManager
  allowedOrigins?: readonly string[]
  source?: { allowRead?: readonly string[], allowOpen?: boolean, maxFileSize?: number }
  events?: EventEmitter
  spawn?: EditorSpawn
  web?: { distDir: string }
  analysis?: AnalysisManager
  mutation?: { allowMutations?: boolean }
  dependency?: { allowInstall?: boolean, fetch?: FetchLike, registryUrl?: string, run?: DependencyInstallRunner }
  mcpState?: () => { status: 'available' | 'stale' | 'offline', lastSeenAt?: number }
}

export function createBridgeHttpHandler(options: BridgeHttpOptions) {
  const allowedOrigins = options.allowedOrigins ?? []
  const currentRevision = () => revisionOf(inspectProject({ root: options.root }).plan)
  const isCurrentPlan = (body: Record<string, unknown>) => {
    const inspection = inspectProject({ root: options.root })
    return body.revision === revisionOf(inspection.plan) && sameJson(body.plan, inspection.plan)
  }
  const configPreviewTokens = new Map<string, { revision: string, expiresAt: number }>()
  const dependencies = new DependencyService({ root: options.root, fetch: options.dependency?.fetch, registryUrl: options.dependency?.registryUrl, run: options.dependency?.run })
  return (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? '/', 'http://bridge.local')
    const origin = request.headers.origin
    if (origin && !isAllowedOrigin(origin, allowedOrigins))
      return sendJson(response, 403, { error: 'origin-not-allowed' })
    if (origin)
      response.setHeader('Access-Control-Allow-Origin', origin)
    response.setHeader('Vary', 'Origin')
    response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    if (request.method === 'OPTIONS')
      return response.writeHead(204).end()
    const authorized = options.auth.verify(readBearerToken(request.headers.authorization), origin)
    const requireAuthorization = () => {
      if (authorized)
        return true
      sendJson(response, 401, { error: 'authorization-required' })
      return false
    }

    if (request.method === 'GET' && url.pathname === '/api/health') {
      return sendJson(response, 200, {
        service: 'wechat-inspector',
        protocolVersion: '1',
        authorization: options.auth.status(),
        mcp: options.mcpState?.() ?? readMcpHeartbeatStatus(options.root),
        capabilities: {
          project: true,
          report: true,
          sourceRead: true,
          sourceOpen: options.source?.allowOpen !== false,
          analysis: true,
          dependencies: true,
          packageInstall: options.dependency?.allowInstall === true,
        },
      })
    }
    if (request.method === 'GET' && url.pathname === '/api/analysis/status') {
      if (!requireAuthorization())
        return
      return sendJson(response, 200, { task: options.analysis?.status() ?? null, cache: options.analysis?.cache.getStatus(options.analysis.fingerprint) ?? { status: 'unknown' } })
    }
    if (request.method === 'POST' && url.pathname === '/api/analysis/start') {
      if (!requireAuthorization())
        return
      return readBody(request).then((body) => {
        const inspection = inspectProject({ root: options.root })
        const revision = revisionOf(inspection.plan)
        const runtimeError = nodeRuntimeError(inspection.plan, inspection.nodeRuntime)
        if (runtimeError)
          return sendJson(response, 409, { error: 'node-runtime-unavailable', message: runtimeError, nodeRuntime: inspection.nodeRuntime })
        if (body.revision !== revision || !sameJson(body.plan, inspection.plan))
          return sendJson(response, 409, { error: 'plan-revision-conflict', revision })
        if (!options.analysis)
          return sendJson(response, 503, { error: 'analysis-unavailable' })
        return sendJson(response, 202, { task: options.analysis.start(), revision })
      })
    }
    if (request.method === 'POST' && url.pathname === '/api/analysis/cancel') {
      if (!requireAuthorization())
        return
      return readBody(request).then((body) => {
        if (!isCurrentPlan(body))
          return sendJson(response, 409, { error: 'plan-revision-conflict', revision: currentRevision() })
        return sendJson(response, 200, { cancelled: options.analysis?.cancel() ?? false })
      })
    }
    if (request.method === 'POST' && url.pathname === '/api/analysis/run') {
      if (!requireAuthorization())
        return
      return readBody(request).then((body) => {
        const inspection = inspectProject({ root: options.root })
        const revision = revisionOf(inspection.plan)
        const runtimeError = nodeRuntimeError(inspection.plan, inspection.nodeRuntime)
        if (runtimeError)
          return sendJson(response, 409, { error: 'node-runtime-unavailable', message: runtimeError, nodeRuntime: inspection.nodeRuntime })
        if (body.revision !== revision || !sameJson(body.plan, inspection.plan))
          return sendJson(response, 409, { error: 'plan-revision-conflict', revision })
        if (!options.analysis)
          return sendJson(response, 503, { error: 'analysis-unavailable' })
        return sendJson(response, 202, { task: options.analysis!.start(), revision })
      })
    }
    if (request.method === 'GET' && url.pathname === '/api/analysis/report') {
      if (!requireAuthorization())
        return
      const current = options.analysis?.cache.loadCurrent()
      if (!current)
        return sendJson(response, 404, { error: 'analysis-report-not-found' })
      const report = readCacheJson(options.analysis!.cache.runDirectory(current.taskId), 'analysis-report.json')
      return report === undefined ? sendJson(response, 404, { error: 'analysis-report-not-found' }) : sendJson(response, 200, report)
    }
    if (request.method === 'GET' && url.pathname === '/api/analysis/logs') {
      if (!requireAuthorization())
        return
      return sendJson(response, 200, { taskId: options.analysis?.status()?.taskId, logs: sanitizeLogs(options.analysis?.logs() ?? []) })
    }
    if (request.method === 'GET' && url.pathname === '/api/adapters') {
      const inspection = inspectProject({ root: options.root })
      return sendJson(response, 200, inspection.candidates.map(candidate => ({ id: candidate.id, name: candidate.id })))
    }
    if (request.method === 'GET' && url.pathname === '/api/project/inspect') {
      const inspection = inspectProject({ root: options.root })
      return inspectArtifactPreview({ root: options.root, plan: inspection.plan }).then(preview => sendJson(response, 200, { project: inspection.project, adapter: inspection.adapter?.id, adapterSource: inspection.adapterSource, candidates: inspection.candidates.map(candidate => ({ id: candidate.id })), plan: inspection.plan, revision: revisionOf(inspection.plan), config: inspection.config.source, configPath: inspection.config.source ? path.resolve(options.root, inspection.config.source) : undefined, diagnostics: inspection.detectionDiagnostics, nodeRuntime: inspection.nodeRuntime, preview }))
    }
    if (request.method === 'GET' && url.pathname === '/api/project/node-runtime') {
      if (!requireAuthorization())
        return
      return sendJson(response, 200, inspectNodeRuntime(options.root))
    }
    if (request.method === 'POST' && url.pathname === '/api/project/node-runtime') {
      if (!requireAuthorization())
        return
      return readBody(request).then(async (body) => {
        try {
          const runtime = await configureNodeRuntime({
            root: options.root,
            version: typeof body.version === 'string' ? body.version : '',
            install: body.install === true,
          })
          options.analysis?.markStale()
          options.events?.emit('project.node-runtime.changed', { nodeRuntime: runtime, at: Date.now() })
          return sendJson(response, 200, runtime)
        }
        catch (error) {
          if (error instanceof NodeRuntimeServiceError)
            return sendJson(response, 409, { error: error.code, message: error.message, nodeRuntime: inspectNodeRuntime(options.root) })
          throw error
        }
      })
    }
    if (request.method === 'POST' && url.pathname === '/api/project/config') {
      if (!requireAuthorization())
        return
      return readBody(request).then((body) => {
        if (options.mutation?.allowMutations !== true)
          return sendJson(response, 403, { error: 'mutation-disabled' })
        const inspection = inspectProject({ root: options.root })
        const revision = revisionOf(inspection.plan)
        if (body.revision !== revision || !sameJson(body.plan, inspection.plan))
          return sendJson(response, 409, { error: 'plan-revision-conflict', revision })
        if (body.preview === true) {
          const token = randomBytes(24).toString('hex')
          configPreviewTokens.set(token, { revision, expiresAt: Date.now() + 10 * 60 * 1000 })
          return sendJson(response, 200, { preview: true, previewToken: token, expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(), revision })
        }
        if (body.confirmation !== true || typeof body.previewToken !== 'string')
          return sendJson(response, 400, { error: 'mutation-confirmation-required' })
        const preview = configPreviewTokens.get(body.previewToken)
        if (!preview || preview.revision !== revision || preview.expiresAt <= Date.now())
          return sendJson(response, 403, { error: 'preview-token-invalid' })
        configPreviewTokens.delete(body.previewToken)
        const generated = ensureInspectorConfig({ root: options.root })
        options.events?.emit('project.config.generated', { file: generated.source, revision, rechecked: true })
        return sendJson(response, generated.status, { ...generated, file: generated.source, revision, rechecked: true })
      })
    }
    if (request.method === 'GET' && url.pathname === '/api/authorization/status')
      return sendJson(response, 200, options.auth.status())
    if (request.method === 'POST' && url.pathname === '/api/authorization/request') {
      const pending = options.auth.request()
      options.events?.emit('authorization.requested', { code: pending.code, expiresAt: pending.expiresAt })
      return sendJson(response, 200, { status: pending.status, expiresAt: pending.expiresAt })
    }
    if (request.method === 'POST' && url.pathname === '/api/authorization/confirm') {
      return readBody(request).then(({ code }) => {
        const session = options.auth.confirm(typeof code === 'string' ? code : '', origin)
        if (!session)
          return sendJson(response, 401, { error: 'invalid-authorization-code' })
        options.events?.emit('authorization.changed', { status: 'authorized', at: Date.now() })
        return sendJson(response, 200, { status: 'authorized', ...session })
      })
    }
    if (request.method === 'POST' && url.pathname === '/api/authorization/revoke') {
      if (!requireAuthorization())
        return
      options.auth.revoke()
      options.events?.emit('authorization.changed', { status: 'revoked', at: Date.now() })
      return sendJson(response, 200, { status: 'revoked' })
    }
    if (request.method === 'GET' && url.pathname === '/api/project/manifest') {
      const manifest = readProjectManifest(options.root)
      return sendJson(response, 200, { ...manifest, project: { ...manifest.project, root: '.' }, authorization: options.auth.status() })
    }
    if (request.method === 'GET' && url.pathname === '/api/project/package') {
      return sendJson(response, 200, describeProjectPackage(options.root, { path: url.searchParams.get('path') ?? undefined, packageName: url.searchParams.get('packageName') ?? undefined }))
    }
    if (request.method === 'GET' && url.pathname === '/api/project/dependencies') {
      if (!requireAuthorization())
        return
      return handleDependencyResponse(response, () => Promise.resolve({ ...dependencies.manifest(), installEnabled: options.dependency?.allowInstall === true }))
    }
    if (request.method === 'GET' && url.pathname.startsWith('/api/project/dependencies/versions/')) {
      if (!requireAuthorization())
        return
      const name = decodeURIComponent(url.pathname.slice('/api/project/dependencies/versions/'.length))
      return handleDependencyResponse(response, () => dependencies.versions(name))
    }
    if (request.method === 'GET' && url.pathname.startsWith('/api/project/dependencies/compatibility/')) {
      if (!requireAuthorization())
        return
      const suffix = url.pathname.slice('/api/project/dependencies/compatibility/'.length)
      const separator = suffix.lastIndexOf('/')
      const name = decodeURIComponent(suffix.slice(0, separator))
      const version = decodeURIComponent(suffix.slice(separator + 1))
      return handleDependencyResponse(response, () => dependencies.compatibility(name, version))
    }
    if (request.method === 'POST' && url.pathname === '/api/project/dependencies/install') {
      if (!requireAuthorization())
        return
      if (options.dependency?.allowInstall !== true)
        return sendJson(response, 403, { error: 'package-install-disabled', message: 'Restart Bridge with --allow-package-install to enable dependency installation.' })
      return readBody(request).then(body => handleDependencyResponse(response, async () => {
        const result = await dependencies.install({
          name: typeof body.name === 'string' ? body.name : '',
          version: typeof body.version === 'string' ? body.version : '',
          section: body.section as never,
          confirmation: typeof body.confirmation === 'string' ? body.confirmation : '',
        })
        options.events?.emit('project.dependencies.changed', { name: result.name, version: result.version, section: result.section, at: Date.now() })
        return result
      }))
    }
    if (request.method === 'GET' && url.pathname === '/api/report/summary') {
      const reports = loadOverviewReports(options.root, options.analysis)
      const summary = summarizeOptimizerReports(reports)
      return sendJson(response, 200, {
        stages: summary.stages,
        availableStages: (['before', 'plan', 'after'] as const).filter(stage => reports[stage]),
        decisions: reports.decisions.map(normalizeStrategyDecision).filter((decision): decision is NormalizedStrategyDecision => decision !== undefined),
        sizeComparison: createPackageSizeComparison(reports) ?? null,
        wechat: Boolean(reports.wechatAfter),
      })
    }
    if (request.method === 'GET' && url.pathname === '/api/graph/query') {
      const service = createLayeredGraphQueryService(loadOptimizerReports(options.root))
      return sendJson(response, 200, service.query({ layer: asLayer(url.searchParams.get('layer')), nodeId: url.searchParams.get('nodeId') ?? undefined, maxNodes: toNumber(url.searchParams.get('maxNodes')), maxRelations: toNumber(url.searchParams.get('maxRelations')) }))
    }
    if (request.method === 'GET' && url.pathname.startsWith('/api/report/stage/')) {
      const stage = url.pathname.slice('/api/report/stage/'.length)
      if (!['before', 'plan', 'after'].includes(stage))
        return sendJson(response, 404, { error: 'report-stage-not-found' })
      const report = loadOptimizerReports(options.root)[stage as 'before' | 'plan' | 'after']
      return report
        ? sendJson(response, 200, createVisualizationStage(report, stage as 'before' | 'plan' | 'after'))
        : sendJson(response, 404, { error: 'report-stage-not-found' })
    }
    if (request.method === 'GET' && url.pathname === '/api/report/decisions') {
      return sendJson(response, 200, { decisions: filterDecisions(loadOptimizerReports(options.root).decisions, url.searchParams) })
    }
    if (request.method === 'GET' && url.pathname === '/api/diagnostics') {
      const reports = loadOptimizerReports(options.root)
      return sendJson(response, 200, createDiagnostics((reports.after?.diagnostics ?? []).flatMap(item => typeof item === 'object' && item ? [{ kind: 'report', context: item as Record<string, unknown> }] : [])))
    }
    if (request.method === 'GET' && url.pathname === '/api/config') {
      if (!requireAuthorization())
        return
      const config = loadInspectorConfig({ root: options.root })
      return sendJson(response, 200, { source: config.source, diagnostics: config.diagnostics, config: sanitizeConfigValue(config.config) })
    }
    if (request.method === 'GET' && url.pathname === '/api/source/resolve') {
      if (!requireAuthorization())
        return
      return sendJson(response, 200, resolveSourceLocation({ root: options.root, nodeId: url.searchParams.get('nodeId') ?? '', allowRead: options.source?.allowRead }))
    }
    if (request.method === 'GET' && url.pathname === '/api/source/read') {
      if (!requireAuthorization())
        return
      try {
        return sendJson(response, 200, readSourceFile({ root: options.root, path: url.searchParams.get('path') ?? '', startLine: toNumber(url.searchParams.get('startLine')), endLine: toNumber(url.searchParams.get('endLine')), allowRead: options.source?.allowRead, maxFileSize: options.source?.maxFileSize }))
      }
      catch (error) { return sendJson(response, error instanceof SourceAccessError ? error.statusCode : 400, { error: error instanceof Error ? error.message : String(error) }) }
    }
    if (request.method === 'POST' && url.pathname === '/api/source/open') {
      if (!requireAuthorization())
        return
      if (options.source?.allowOpen === false)
        return sendJson(response, 403, { error: 'source-open-disabled' })
      return readBody(request).then(async (body) => {
        try {
          const location = resolveOpenLocation(options.root, body, options.source?.allowRead)
          const result = await openInEditor({
            root: options.root,
            path: location.path,
            line: typeof body.line === 'number' ? body.line : location.line,
            column: typeof body.column === 'number' ? body.column : location.column,
            mode: body.mode === 'vscode' || body.mode === 'system' ? body.mode : 'preferred',
            allowRead: options.source?.allowRead,
            spawn: options.spawn,
          })
          return sendJson(response, 200, result)
        }
        catch (error) {
          const status = error instanceof SourceAccessError ? error.statusCode : error instanceof EditorOpenError ? 503 : 400
          return sendJson(response, status, { error: error instanceof Error ? error.message : String(error) })
        }
      })
    }
    if (request.method === 'GET' && options.web && !url.pathname.startsWith('/api/') && url.pathname !== '/source') {
      return serveWebAsset(response, options.web.distDir, url.pathname).then((served) => {
        if (!served)
          sendJson(response, 404, { error: 'not-found' })
      })
    }
    return sendJson(response, 404, { error: 'not-found' })
  }
}

function loadOverviewReports(root: string, analysis?: AnalysisManager): OptimizerReports {
  const reports = loadOptimizerReports(root)
  const current = analysis?.cache.loadCurrent()
  if (!analysis || !current)
    return reports
  const published = readCacheJson(analysis.cache.runDirectory(current.taskId), 'analysis-report.json')
  if (!published || typeof published !== 'object')
    return reports
  const report = published as Record<string, unknown>
  return {
    ...reports,
    wechatBefore: asWechatSizeAnalysis(report.before) ?? reports.wechatBefore,
    wechatAfter: asWechatSizeAnalysis(report.after) ?? reports.wechatAfter,
  }
}

function asWechatSizeAnalysis(value: unknown): WechatSizeAnalysis | undefined {
  return value && typeof value === 'object' ? value as WechatSizeAnalysis : undefined
}

function nodeRuntimeError(plan: AnalysisPlan | undefined, runtime: ProjectNodeRuntime): string | undefined {
  if (plan?.metadata?.nodeRuntimeManager !== 'nvm' || runtime.status === 'ready')
    return undefined
  if (runtime.status === 'missing-nvm')
    return `未检测到 NVM，无法使用项目要求的 Node ${runtime.requestedVersion ?? '版本'} 构建。请先安装 NVM，或在构建配置中重新检测。`
  return `Node ${runtime.requestedVersion ?? '目标版本'} 尚未安装。请在构建配置中通过 NVM 安装后再分析。`
}

function resolveOpenLocation(root: string, body: Record<string, unknown>, allowRead?: readonly string[]) {
  if (typeof body.path === 'string' && body.path) {
    return { path: body.path, line: undefined as number | undefined, column: undefined as number | undefined }
  }
  if (typeof body.nodeId === 'string' && body.nodeId) {
    const resolved = resolveSourceLocation({ root, nodeId: body.nodeId, allowRead })
    if (resolved.resolved)
      return resolved.location
    throw new SourceAccessError('READ_NOT_ALLOWED', `Unable to resolve source location: ${resolved.reason}`, 404)
  }
  throw new SourceAccessError('READ_NOT_ALLOWED', 'Provide either nodeId or path to open a source file.', 400)
}

function filterDecisions(decisions: readonly unknown[], params: URLSearchParams) {
  const normalized = decisions
    .map(normalizeStrategyDecision)
    .filter((decision): decision is NormalizedStrategyDecision => decision !== undefined)
  const filters = ['packageName', 'strategyName', 'status', 'subpackage'].map(key => ({ key, value: params.get(key) }))
  return normalized.filter(decision => filters.every(({ key, value }) => !value || String(decision[key] ?? '') === value))
}

function sendJson(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(body))
}
async function handleDependencyResponse(response: ServerResponse, operation: () => Promise<unknown>) {
  try {
    return sendJson(response, 200, await operation())
  }
  catch (error) {
    if (error instanceof DependencyServiceError)
      return sendJson(response, error.status, { error: error.code, message: error.message, ...(error.details === undefined ? {} : { details: error.details }) })
    return sendJson(response, 500, { error: 'dependency-service-failed', message: error instanceof Error ? error.message : String(error) })
  }
}
function revisionOf(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value ?? null)).digest('hex')
}
function sameJson(left: unknown, right: unknown) {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null)
}
function readCacheJson(directory: string, filename: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(path.join(directory, filename), 'utf8'))
  }
  catch { return undefined }
}
function sanitizeLogs(logs: readonly unknown[]) {
  return logs.slice(-200).map((entry) => {
    const value = typeof entry === 'object' && entry ? { ...(entry as Record<string, unknown>) } : { message: String(entry) }
    if (typeof value.message === 'string')
      value.message = value.message.slice(0, 4_000).replace(/((?:token|password|secret|privatekey|authorization|cookie)\s*[=:]\s*)[^\s,;]+/gi, '$1[REDACTED]').replace(/\/(?:Users|home|private)\/\S+/g, '[PROJECT_PATH]')
    return value
  })
}
function readBearerToken(value: string | undefined) {
  return value?.startsWith('Bearer ') ? value.slice(7) : undefined
}
function toNumber(value: string | null) {
  return value && Number.isFinite(Number(value)) ? Number(value) : undefined
}

function asLayer(value: string | null): 'source' | 'bundle' | 'artifact' | undefined {
  return value === 'source' || value === 'bundle' || value === 'artifact' ? value : undefined
}
function isAllowedOrigin(origin: string, patterns: readonly string[]) {
  return patterns.some(pattern => new RegExp(`^${pattern.replace(/[|\\{}()[\]^$+?.]/g, '\\$&').split('*').join('.*')}$`).test(origin))
}
async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const chunk of request)
    chunks.push(Buffer.from(chunk))
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>
  }
  catch {
    return {}
  }
}
