import type { ProjectAdapter } from '@zero/wechat-optimizer-core'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ANALYSIS_STATES, AnalysisOrchestrator, UI_NODE_BY_STATE } from './analysis-orchestrator'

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
  it('runs eight internal states and maps them to seven UI nodes', async () => {
    fixtureRoot = fixture()
    const events: string[] = []
    const orchestrator = new AnalysisOrchestrator({
      root: fixtureRoot,
      adapter: adapter(),
      spawn: fakeSpawn as never,
      fingerprint: 'fp-1',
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
})
