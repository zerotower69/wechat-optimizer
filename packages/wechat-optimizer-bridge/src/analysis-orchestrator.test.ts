import type { ProjectAdapter } from '@kaitow/wechat-optimizer-core'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ANALYSIS_STATES, AnalysisOrchestrator, createBuildSandboxEnvironment, terminateProcessTree, UI_NODE_BY_STATE } from './analysis-orchestrator'

const temporaryRoots: string[] = []
afterEach(() => {
  for (const root of temporaryRoots.splice(0))
    fs.rmSync(root, { recursive: true, force: true })
})

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-task4-'))
  temporaryRoots.push(root)
  return root
}

let fixtureRoot = ''

function adapter(): ProjectAdapter {
  return {
    id: 'fake',
    version: '1',
    createPlan: () => ({
      adapterId: 'fake',
      adapterVersion: '1',
      projectRoot: fixtureRoot,
      stages: [
        { id: 'baseline', command: { executable: process.execPath, args: ['-e', ''], shell: false }, outputDirectory: 'dist/before' },
        { id: 'optimized', command: { executable: process.execPath, args: ['-e', ''], shell: false }, outputDirectory: 'dist/after' },
      ],
    }),
  }
}

function fakeSpawn() {
  const child = new EventEmitter() as EventEmitter & { kill: ReturnType<typeof vi.fn>, stdout: EventEmitter, stderr: EventEmitter }
  child.kill = vi.fn(() => {
    queueMicrotask(() => child.emit('close', 143, 'SIGTERM'))
  })
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  queueMicrotask(() => child.emit('close', 0, null))
  return child
}

describe('analysisOrchestrator', () => {
  it('terminates the Unix process group and falls back to the child handle', () => {
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => true)
    const child = { pid: 1234, kill: vi.fn() }
    terminateProcessTree(child, 'linux')
    expect(kill).toHaveBeenCalledWith(-1234, 'SIGTERM')
    expect(child.kill).toHaveBeenCalledWith('SIGTERM')
    kill.mockRestore()
  })
  it('runs eight internal states and maps them to seven UI nodes', async () => {
    fixtureRoot = fixture()
    const events: string[] = []
    const orchestrator = new AnalysisOrchestrator({
      root: fixtureRoot,
      adapter: adapter(),
      spawn: fakeSpawn as never,
      fingerprint: 'fp-1',
      mode: 'optimize',
      analyzer: {
        measure: async stage => ({ measurement: 'estimated', totals: { size: stage === 'baseline' ? 10 : 8, fileCount: 1 }, packages: [] }),
        graph: async () => ({ nodes: [{ id: 'n' }], links: [{ source: 'n', target: 'n' }] }),
      },
      onEvent: event => events.push(event.type === 'state' ? event.state : event.type),
    })

    const result = await orchestrator.start()

    expect(result.status).toBe('succeeded')
    expect(events.filter(value => ANALYSIS_STATES.includes(value as never))).toEqual([...ANALYSIS_STATES])
    expect(UI_NODE_BY_STATE.detect).toBe('inspect')
    expect(UI_NODE_BY_STATE.validate).toBe('inspect')
    expect(new Set(Object.values(UI_NODE_BY_STATE)).size).toBe(7)
  })

  it('runs only the baseline build in analyze mode', async () => {
    fixtureRoot = fixture()
    const spawn = vi.fn(fakeSpawn)
    const result = await new AnalysisOrchestrator({
      root: fixtureRoot,
      adapter: adapter(),
      mode: 'analyze',
      spawn: spawn as never,
      fingerprint: 'fp-analyze',
      analyzer: {
        measure: async () => ({ measurement: 'estimated', totals: { size: 10, fileCount: 1 }, packages: [] }),
        graph: async () => ({ nodes: [{ id: 'n' }], links: [] }),
      },
    }).start()

    expect(result.status).toBe('succeeded')
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(result.states).not.toContain('build:optimized')
    expect(result.report).toMatchObject({ mode: 'analyze', measurement: 'preview', sourceRecommendations: [] })
  })

  it('returns the existing task id for concurrent runs of one project', async () => {
    fixtureRoot = fixture()
    let resolveBuild!: () => void
    const wait = new Promise<void>((resolve) => {
      resolveBuild = resolve
    })
    const spawn = vi.fn(() => {
      const child = new EventEmitter() as EventEmitter & { kill: ReturnType<typeof vi.fn>, stdout: EventEmitter, stderr: EventEmitter }
      child.kill = vi.fn()
      child.stdout = new EventEmitter()
      child.stderr = new EventEmitter()
      wait.then(() => child.emit('close', 0, null))
      return child
    })
    const options = { root: fixtureRoot, adapter: adapter(), spawn: spawn as never, fingerprint: 'fp-1', analyzer: { measure: async () => ({}), graph: async () => ({}) } }
    const first = new AnalysisOrchestrator(options)
    const second = new AnalysisOrchestrator(options)
    const running = first.start()
    const duplicate = await second.start()
    resolveBuild()

    expect(duplicate.taskId).toBe(first.taskId)
    await running
  })

  it('uses shell false and terminates a timed out child', async () => {
    fixtureRoot = fixture()
    const child = new EventEmitter() as EventEmitter & { kill: ReturnType<typeof vi.fn>, stdout: EventEmitter, stderr: EventEmitter }
    child.kill = vi.fn()
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    const spawn = vi.fn(() => child)
    const result = await new AnalysisOrchestrator({
      root: fixtureRoot,
      adapter: adapter(),
      spawn: spawn as never,
      fingerprint: 'fp-1',
      timeoutMs: 1,
      analyzer: { measure: async () => ({}), graph: async () => ({}) },
    }).start()

    expect(result.status).toBe('failed')
    expect(result.error?.code).toBe('timeout')
    expect(child.kill).toHaveBeenCalled()
    expect(spawn.mock.calls[0]?.[2]).toMatchObject({ shell: false })
  })

  it('rejects build output directories outside the project root', async () => {
    fixtureRoot = fixture()
    const outsideAdapter = (): ProjectAdapter => ({
      ...adapter(),
      createPlan: () => ({
        ...adapter().createPlan({} as never),
        stages: [{ id: 'baseline', command: { executable: process.execPath, args: [], shell: false }, outputDirectory: '../outside' }, { id: 'optimized', command: { executable: process.execPath, args: [], shell: false }, outputDirectory: 'dist/after' }],
      }),
    })

    const result = await new AnalysisOrchestrator({
      root: fixtureRoot,
      adapter: outsideAdapter(),
      spawn: vi.fn() as never,
      fingerprint: 'fp-1',
      analyzer: { measure: async () => ({}), graph: async () => ({}) },
    }).start()

    expect(result).toMatchObject({ status: 'failed', error: { code: 'failed' } })
    expect(result.error?.message).toMatch(/inside the project root/i)
  })

  it('fails the build stage when a WeChat build exits zero without app.json', async () => {
    fixtureRoot = fixture()
    const wechatAdapter: ProjectAdapter = {
      ...adapter(),
      createPlan: () => ({
        ...adapter().createPlan({} as never),
        metadata: { platform: 'mp-weixin' },
      }),
    }

    const result = await new AnalysisOrchestrator({
      root: fixtureRoot,
      adapter: wechatAdapter,
      spawn: fakeSpawn as never,
      fingerprint: 'fp-empty-output',
      analyzer: { measure: async () => ({}), graph: async () => ({}) },
    }).start()

    expect(result).toMatchObject({ status: 'failed', error: { code: 'build-output-missing' } })
    expect(result.states).toContain('build:baseline')
    expect(result.states).not.toContain('measure:baseline')
  })

  it('isolates build temp/cache paths and drops unrelated host secrets', () => {
    fixtureRoot = fixture()
    const sandboxDirectory = path.join(fixtureRoot, 'sandbox')

    const environment = createBuildSandboxEnvironment({
      root: fixtureRoot,
      sandboxDirectory,
      baseEnvironment: { PATH: '/usr/bin', HOME: '/tmp/home', SECRET_TOKEN: 'do-not-inherit' },
      environment: { WECHAT_OPTIMIZER_MODE: 'analyze' },
    })

    expect(environment).toMatchObject({
      PATH: '/usr/bin',
      HOME: '/tmp/home',
      WECHAT_OPTIMIZER_MODE: 'analyze',
      WECHAT_INSPECTOR_SANDBOX: '1',
      TMPDIR: path.join(sandboxDirectory, 'tmp'),
    })
    expect(environment).not.toHaveProperty('SECRET_TOKEN')
  })

  it('redacts secrets from build logs', async () => {
    fixtureRoot = fixture()
    const child = new EventEmitter() as EventEmitter & { kill: ReturnType<typeof vi.fn>, stdout: EventEmitter, stderr: EventEmitter }
    child.kill = vi.fn()
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    const events: string[] = []
    const spawn = vi.fn(() => {
      queueMicrotask(() => {
        child.stdout.emit('data', 'token=super-secret Bearer abc123')
        child.emit('close', 0, null)
      })
      return child
    })

    const result = await new AnalysisOrchestrator({
      root: fixtureRoot,
      adapter: adapter(),
      spawn: spawn as never,
      fingerprint: 'fp-1',
      analyzer: { measure: async () => ({ measurement: 'estimated', totals: { size: 1, fileCount: 1 }, packages: [{ root: 'main', size: 1, fileCount: 1 }] }), graph: async () => ({}) },
      onEvent: event => event.type === 'log' && events.push(event.message ?? ''),
    }).start()

    expect(result.status).toBe('succeeded')
    expect(events.join('\n')).toContain('token=[REDACTED]')
    expect(events.join('\n')).toContain('Bearer [REDACTED]')
    expect(events.join('\n')).not.toContain('super-secret')
    expect(events.join('\n')).not.toContain('abc123')
  })
})
