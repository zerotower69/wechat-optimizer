import type { AnalysisMode, AnalysisPlan, BuildStageId, ProjectAdapter } from '@kaitow/wechat-optimizer-core'
import type { Buffer } from 'node:buffer'
import type { ChildProcess } from 'node:child_process'
import { execFileSync, spawn as nodeSpawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { assertValidAnalysisPlan, mergeAnalysisReport } from '@kaitow/wechat-optimizer-core'
import { AnalysisCache } from './analysis-cache'
import { inspectProject } from './project-inspection'

export const ANALYSIS_STATES = ['detect', 'validate', 'build:baseline', 'measure:baseline', 'build:optimized', 'measure:optimized', 'merge:graph', 'publish'] as const
export type AnalysisState = typeof ANALYSIS_STATES[number]
export const UI_NODE_BY_STATE: Record<AnalysisState, 'inspect' | 'baseline-build' | 'baseline-measure' | 'optimized-build' | 'optimized-measure' | 'merge' | 'publish'> = {
  'detect': 'inspect',
  'validate': 'inspect',
  'build:baseline': 'baseline-build',
  'measure:baseline': 'baseline-measure',
  'build:optimized': 'optimized-build',
  'measure:optimized': 'optimized-measure',
  'merge:graph': 'merge',
  'publish': 'publish',
}

export interface AnalysisEvent { type: 'state' | 'log' | 'status' | 'cache', state?: AnalysisState, node?: string, taskId?: string, status?: string, message?: string, level?: 'info' | 'warn' | 'error', data?: unknown }
export interface AnalysisMeasurement { measurement?: 'official' | 'estimated', [key: string]: unknown }
export interface AnalysisAnalyzer { measure: (stage: BuildStageId, outputDirectory: string) => Promise<AnalysisMeasurement>, graph: (root: string) => Promise<{ nodes?: unknown[], links?: unknown[], diagnostics?: unknown[] }> }
export interface AnalysisResult { taskId: string, status: 'succeeded' | 'failed' | 'cancelled', states: readonly AnalysisState[], report?: unknown, error?: { code: string, message: string } }
export interface AnalysisTaskSnapshot { taskId: string, status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled', states: readonly AnalysisState[], result?: AnalysisResult }
export interface AnalysisOrchestratorOptions {
  root: string
  adapter?: ProjectAdapter
  customAdapter?: ProjectAdapter
  fingerprint: string
  analyzer: AnalysisAnalyzer
  cache?: AnalysisCache
  timeoutMs?: number
  mode?: AnalysisMode
  spawn?: typeof nodeSpawn
  onEvent?: (event: AnalysisEvent) => void
}

const activeTasks = new Map<string, AnalysisOrchestrator>()
const DEFAULT_BUILD_TIMEOUT_MS = 10 * 60_000

export class AnalysisOrchestrator extends EventEmitter {
  readonly taskId = randomUUID()
  private readonly options: AnalysisOrchestratorOptions
  private readonly cache: AnalysisCache
  private child?: ChildProcess
  private cancelled = false
  private started = false
  private readonly visited: AnalysisState[] = []

  constructor(options: AnalysisOrchestratorOptions) {
    super()
    this.options = options
    this.cache = options.cache ?? new AnalysisCache(options.root)
  }

  static active(root: string): AnalysisOrchestrator | undefined { return activeTasks.get(path.resolve(root)) }

  async start(): Promise<AnalysisResult> {
    const root = path.resolve(this.options.root)
    const active = activeTasks.get(root)
    if (active && active !== this)
      return { taskId: active.taskId, status: 'cancelled', states: active.visited }
    if (this.started)
      throw new Error('Analysis task has already started.')
    this.started = true
    activeTasks.set(root, this)
    try {
      const inspection = await this.runState('detect', () => inspectProject({ root, explicitAdapter: this.options.adapter, customAdapter: this.options.customAdapter }))
      const plan = await this.runState('validate', () => assertValidAnalysisPlan(inspection.plan))
      const before = await this.runStage('baseline', plan)
      const after = this.options.mode === 'analyze' ? undefined : await this.runStage('optimized', plan)
      const graph = await this.runState('merge:graph', () => this.options.analyzer.graph(root))
      const diagnostics = [...(inspection.detectionDiagnostics ?? []), ...(graph.diagnostics ?? [])]
      const linkedNodeIds = new Set((graph.links ?? []).flatMap((link) => {
        if (!link || typeof link !== 'object')
          return []
        const record = link as Record<string, unknown>
        return [record.source, record.target].filter((id): id is string => typeof id === 'string')
      }))
      const linkedNodes = linkedNodeIds.size
      const totalNodes = graph.nodes?.length ?? 0
      if (totalNodes > 0 && linkedNodes < totalNodes)
        diagnostics.push({ kind: 'graph-coverage', level: 'warning', message: `Dependency graph coverage is ${linkedNodes}/${totalNodes}.` })
      const reportBase = {
        generatedAt: new Date().toISOString(),
        projectDir: root,
        adapter: { id: inspection.adapter?.id, version: inspection.adapter?.version, source: inspection.adapterSource },
        buildEnvironment: { node: process.version },
        fingerprint: { value: this.options.fingerprint },
        effectiveConfig: { source: inspection.config.source ?? 'default', files: Object.keys(inspection.config.config) },
        graph: { nodes: graph.nodes ?? [], links: graph.links ?? [], coverage: { linkedNodes, totalNodes, ratio: totalNodes > 0 ? linkedNodes / totalNodes : 1 } },
        decisions: [],
        diagnostics,
      }
      const files: Record<string, unknown> = {
        'analysis-manifest.json': { taskId: this.taskId, fingerprint: this.options.fingerprint },
        'wechat-size.before.json': before,
        'dependency-graph.before.json': graph,
        'strategy-decisions.json': [],
      }
      const report = this.options.mode === 'analyze'
        ? { schemaVersion: 2, mode: 'analyze', measurement: 'preview', ...reportBase, before, sourceRecommendations: [] }
        : mergeAnalysisReport({
            ...reportBase,
            before,
            after: after!,
            graph: { nodes: reportBase.graph.nodes, links: reportBase.graph.links },
          })
      if (after) {
        files['wechat-size.after.json'] = after
        files['dependency-graph.after.json'] = { nodes: reportBase.graph.nodes, links: reportBase.graph.links }
      }
      await this.runState('publish', () => this.cache.publish({ taskId: this.taskId, fingerprint: this.options.fingerprint, report, files }))
      this.emitEvent({ type: 'status', taskId: this.taskId, status: 'succeeded' })
      return { taskId: this.taskId, status: 'succeeded', states: this.visited, report }
    }
    catch (error) {
      const cancelled = this.cancelled
      this.cache.abortRun(this.taskId, cancelled ? 'cancelled' : 'failed')
      const normalized = normalizeError(error, cancelled ? 'cancelled' : 'failed')
      this.emitEvent({ type: 'status', taskId: this.taskId, status: cancelled ? 'cancelled' : 'failed', data: normalized })
      return { taskId: this.taskId, status: cancelled ? 'cancelled' : 'failed', states: this.visited, error: normalized }
    }
    finally {
      activeTasks.delete(root)
      this.child = undefined
    }
  }

  cancel(): void {
    this.cancelled = true
    if (this.child)
      terminateProcessTree(this.child)
  }

  get states(): readonly AnalysisState[] { return this.visited }

  private async runStage(stage: BuildStageId, plan: AnalysisPlan): Promise<AnalysisMeasurement> {
    const buildState = stage === 'baseline' ? 'build:baseline' : 'build:optimized'
    const measureState = stage === 'baseline' ? 'measure:baseline' : 'measure:optimized'
    const build = plan.stages.find(item => item.id === stage)
    if (!build)
      throw new Error(`Missing ${stage} build stage.`)
    await this.runState(buildState, async () => {
      const sandboxDirectory = fs.mkdtempSync(path.join(os.tmpdir(), `wechat-inspector-${stage}-`))
      try {
        const environment = createBuildSandboxEnvironment({ root: this.options.root, sandboxDirectory, environment: build.environment })
        this.verifyConfiguredNode(plan, build.command.executable, environment)
        await this.runBuild(build.command.executable, build.command.args, build.outputDirectory, environment)
        this.validateBuildOutput(plan, build.outputDirectory)
      }
      finally {
        fs.rmSync(sandboxDirectory, { recursive: true, force: true })
      }
    })
    return this.runState(measureState, async () => {
      const measurement = await this.options.analyzer.measure(stage, build.outputDirectory)
      return { ...measurement, stage: stage === 'baseline' ? 'before' as const : 'after' as const }
    })
  }

  private validateBuildOutput(plan: AnalysisPlan, outputDirectory: string): void {
    const platform = plan.metadata?.platform
    if (platform !== 'mp-weixin' && platform !== 'weapp')
      return
    const output = path.resolve(this.options.root, outputDirectory)
    if (!fs.existsSync(path.join(output, 'app.json')))
      throw new AnalysisFailure('build-output-missing', `Build completed without a WeChat app.json artifact: ${output}`)
  }

  private verifyConfiguredNode(plan: AnalysisPlan, executable: string, environment: Readonly<Record<string, string>>): void {
    if (plan.metadata?.nodeRuntimeManager !== 'nvm')
      return
    const expectedVersion = typeof plan.metadata.nodeVersion === 'string' ? plan.metadata.nodeVersion : undefined
    const executableDirectory = path.isAbsolute(executable)
      ? path.dirname(executable)
      : firstPathDirectory(environment)
    const nodeExecutable = executableDirectory ? path.join(executableDirectory, process.platform === 'win32' ? 'node.exe' : 'node') : undefined
    if (!nodeExecutable || !fs.existsSync(nodeExecutable))
      throw new AnalysisFailure('node-runtime-missing', 'Configured NVM Node executable was not found in the build sandbox.')
    const actualVersion = execFileSync(nodeExecutable, ['--version'], { env: environment, encoding: 'utf8' }).trim().replace(/^v/, '')
    if (expectedVersion && actualVersion !== expectedVersion)
      throw new AnalysisFailure('node-runtime-mismatch', `Configured Node ${expectedVersion} was requested, but sandbox resolved ${actualVersion}.`)
    this.emitEvent({ type: 'log', taskId: this.taskId, level: 'info', message: `Sandbox Node v${actualVersion} · ${nodeExecutable}` })
  }

  private runBuild(executable: string, args: readonly string[], outputDirectory: string, environment?: Readonly<Record<string, string>>): Promise<void> {
    const root = path.resolve(this.options.root)
    const output = path.resolve(root, outputDirectory)
    if (output !== root && !output.startsWith(`${root}${path.sep}`))
      return Promise.reject(new Error('Build output directory must be inside the project root.'))
    return new Promise((resolve, reject) => {
      const spawn = this.options.spawn ?? nodeSpawn
      const child = spawn(executable, [...args], { cwd: root, env: environment, shell: false, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] })
      this.child = child
      let settled = false
      let timer: NodeJS.Timeout
      const finish = (error?: Error) => {
        if (settled)
          return
        settled = true
        clearTimeout(timer)
        if (error)
          reject(error)
        else
          resolve()
      }
      timer = setTimeout(() => {
        if (this.child)
          terminateProcessTree(this.child)
        finish(new AnalysisFailure('timeout', `Build timed out after ${this.options.timeoutMs ?? DEFAULT_BUILD_TIMEOUT_MS}ms.`))
      }, this.options.timeoutMs ?? DEFAULT_BUILD_TIMEOUT_MS)
      child.stdout?.on('data', (data: Buffer) => {
        this.emitEvent({ type: 'log', taskId: this.taskId, level: 'info', message: redact(data.toString()) })
      })
      child.stderr?.on('data', (data: Buffer) => {
        this.emitEvent({ type: 'log', taskId: this.taskId, level: 'warn', message: redact(data.toString()) })
      })
      child.once('error', error => finish(error))
      child.once('close', (code, signal) => {
        if (this.cancelled)
          return finish(new AnalysisFailure('cancelled', 'Analysis task was cancelled.'))
        if (code !== 0)
          return finish(new AnalysisFailure('build-failed', `Build exited with ${signal ?? `code ${code}`}.`))
        finish()
      })
    })
  }

  private async runState<T>(state: AnalysisState, action: () => Promise<T> | T): Promise<T> {
    if (this.cancelled)
      throw new AnalysisFailure('cancelled', 'Analysis task was cancelled.')
    this.visited.push(state)
    this.emitEvent({ type: 'state', taskId: this.taskId, state, node: UI_NODE_BY_STATE[state] })
    return action()
  }

  private emitEvent(event: AnalysisEvent) {
    this.emit(event.type, event)
    this.options.onEvent?.(event)
  }
}

export function createBuildSandboxEnvironment(options: {
  root: string
  sandboxDirectory: string
  environment?: Readonly<Record<string, string>>
  baseEnvironment?: Readonly<Record<string, string | undefined>>
}): Readonly<Record<string, string>> {
  const baseEnvironment = options.baseEnvironment ?? process.env
  const inherited = Object.fromEntries(Object.entries(baseEnvironment).filter(([key, value]) => value !== undefined && isSandboxEnvironmentKey(key))) as Record<string, string>
  const cacheDirectory = path.join(options.sandboxDirectory, 'cache')
  const temporaryDirectory = path.join(options.sandboxDirectory, 'tmp')
  fs.mkdirSync(cacheDirectory, { recursive: true })
  fs.mkdirSync(temporaryDirectory, { recursive: true })
  return {
    ...inherited,
    ...(options.environment ?? {}),
    PWD: path.resolve(options.root),
    INIT_CWD: path.resolve(options.root),
    TMPDIR: temporaryDirectory,
    TMP: temporaryDirectory,
    TEMP: temporaryDirectory,
    npm_config_cache: path.join(cacheDirectory, 'npm'),
    YARN_CACHE_FOLDER: path.join(cacheDirectory, 'yarn'),
    WECHAT_INSPECTOR_SANDBOX: '1',
  }
}

function isSandboxEnvironmentKey(key: string): boolean {
  return /^(?:PATH|HOME|USER|LOGNAME|SHELL|LANG|LC_.+|TERM|COLORTERM|CI|NVM_DIR|NODE_OPTIONS|PNPM_HOME|COREPACK_HOME)$/i.test(key)
}

function firstPathDirectory(environment: Readonly<Record<string, string>>): string | undefined {
  const pathKey = Object.keys(environment).find(key => key.toLowerCase() === 'path')
  return pathKey ? environment[pathKey]?.split(path.delimiter)[0] : undefined
}

export function terminateProcessTree(child: Pick<ChildProcess, 'pid' | 'kill'>, platform = process.platform): void {
  if (platform === 'win32' && child.pid) {
    try {
      execFileSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' })
    }
    catch {}
  }
  else if (child.pid) {
    try {
      process.kill(-child.pid, 'SIGTERM')
    }
    catch {}
  }
  try {
    child.kill('SIGTERM')
  }
  catch {}
}

export interface AnalysisManagerOptions extends Omit<AnalysisOrchestratorOptions, 'onEvent'> {}

export class AnalysisManager extends EventEmitter {
  private current?: AnalysisOrchestrator
  private snapshot?: AnalysisTaskSnapshot
  readonly cache: AnalysisCache
  private readonly logEntries: Array<Record<string, unknown>> = []

  constructor(private readonly options: AnalysisManagerOptions) {
    super()
    this.cache = options.cache ?? new AnalysisCache(options.root)
  }

  get fingerprint(): string {
    return this.options.fingerprint
  }

  start(): AnalysisTaskSnapshot {
    if (this.current && this.snapshot && (this.snapshot.status === 'queued' || this.snapshot.status === 'running'))
      return this.snapshot
    const task = new AnalysisOrchestrator({ ...this.options, cache: this.cache, onEvent: (event) => {
      if (event.type === 'log' || event.type === 'status')
        this.logEntries.push({ ...event, at: Date.now() })
      if (this.logEntries.length > 500)
        this.logEntries.splice(0, this.logEntries.length - 500)
      if (this.snapshot && event.taskId === this.snapshot.taskId)
        this.snapshot = { ...this.snapshot, status: event.status === 'succeeded' || event.status === 'failed' || event.status === 'cancelled' ? event.status : 'running', states: task.states }
      this.emit('event', event)
    } })
    this.current = task
    this.snapshot = { taskId: task.taskId, status: 'queued', states: [] }
    this.emit('event', { type: 'started', taskId: task.taskId, status: 'queued' })
    void task.start().then((result) => {
      this.snapshot = { taskId: result.taskId, status: result.status, states: result.states, result }
      this.emit('event', { type: 'status', taskId: result.taskId, status: result.status, data: result })
      this.current = undefined
    })
    return this.snapshot
  }

  status(): AnalysisTaskSnapshot | undefined {
    return this.snapshot
  }

  logs(limit = 200): readonly Record<string, unknown>[] {
    return this.logEntries.slice(-Math.max(0, Math.min(limit, 200)))
  }

  cancel(): boolean {
    if (!this.current)
      return false
    this.current.cancel()
    return true
  }

  markStale(): void {
    this.cache.markStale()
    this.emit('event', { type: 'cache', status: 'stale', data: this.cache.getStatus() })
  }
}

class AnalysisFailure extends Error {
  constructor(readonly code: string, message: string) { super(message) }
}

function normalizeError(error: unknown, fallbackCode: string) {
  return { code: error instanceof AnalysisFailure ? error.code : fallbackCode, message: redact(error instanceof Error ? error.message : String(error)) }
}

function redact(value: string): string {
  return value.replace(/((?:token|password|secret|privatekey|authorization|cookie)\s*[=:]\s*)[^\s,;]+/gi, '$1[REDACTED]').replace(/(Bearer\s+)\S+/gi, '$1[REDACTED]')
}
