import type { AnalysisPlan, ProjectAdapter } from './index'
import { expect, it } from 'vitest'
import { defineAnalysisPlan, defineProjectAdapter, resolveProjectAdapter } from './index'

const project = { root: '/tmp/project', manifest: {} }

const explicitAdapter = defineProjectAdapter({
  id: 'explicit',
  version: '1.0.0',
  confidence: 0.9,
  detect: () => ({ confidence: 0.9, reasons: ['explicit'] }),
  createPlan: () => createPlan('explicit'),
})

const customAdapter = defineProjectAdapter({
  id: 'custom',
  version: '1.0.0',
  confidence: 0.9,
  detect: () => ({ confidence: 0.9, reasons: ['custom'] }),
  createPlan: () => createPlan('custom'),
})

function createPlan(adapterId: string): AnalysisPlan {
  return {
    adapterId,
    adapterVersion: '1.0.0',
    projectRoot: project.root,
    stages: [
      { id: 'baseline', command: { executable: 'pnpm', args: ['build'], shell: false }, outputDirectory: 'dist/baseline' },
      { id: 'optimized', command: { executable: 'pnpm', args: ['build'], shell: false }, outputDirectory: 'dist/optimized' },
    ],
  }
}

it('requires baseline and optimized build stages', () => {
  const adapter: ProjectAdapter = explicitAdapter
  expect(() => adapter.createPlan(project)).not.toThrow()
  expect(adapter.createPlan(project).stages.map(stage => stage.id)).toEqual(['baseline', 'optimized'])
  expect(() => defineAnalysisPlan({ ...createPlan('explicit'), stages: [createPlan('explicit').stages[0]] })).toThrow(/baseline and optimized/i)
})

it('uses executable and args with shell disabled for both stages', () => {
  const plan = explicitAdapter.createPlan(project)
  expect(plan.stages).toHaveLength(2)
  for (const stage of plan.stages) {
    expect(stage.command).toEqual(expect.objectContaining({ shell: false }))
    expect(stage.command.executable).toEqual(expect.any(String))
    expect(stage.command.args).toEqual(expect.any(Array))
  }
})

it('prefers an explicit adapter over CustomAdapter', () => {
  const result = resolveProjectAdapter({
    project,
    explicitAdapter,
    customAdapter,
    builtInAdapters: [],
  })

  expect(result.adapter?.id).toBe('explicit')
  expect(result.diagnostics).toEqual([])
})

it('prefers CustomAdapter over built-in adapters', () => {
  const result = resolveProjectAdapter({
    project,
    customAdapter,
    builtInAdapters: [explicitAdapter],
  })

  expect(result.adapter?.id).toBe('custom')
  expect(result.source).toBe('custom')
})

it('returns a conflict diagnostic for tied candidates', () => {
  const first = { ...customAdapter, id: 'first' }
  const second = { ...customAdapter, id: 'second' }
  const result = resolveProjectAdapter({ project, builtInAdapters: [first, second] })

  expect(result.adapter).toBeUndefined()
  expect(result.diagnostics).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: 'adapter-conflict', level: 'error' }),
  ]))
})
