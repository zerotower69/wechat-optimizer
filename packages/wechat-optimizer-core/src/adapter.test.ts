import type { AnalysisPlan, ProjectAdapter } from './index'
import { expect, it } from 'vitest'
import { defineAnalysisPlan, defineProjectAdapter, resolveProjectAdapter, validateAnalysisPlan } from './index'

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

it('only exposes diagnostics from the selected built-in adapter', () => {
  const selected = defineProjectAdapter({
    ...explicitAdapter,
    id: 'selected',
    detect: () => ({
      confidence: 0.9,
      reasons: ['strong match'],
      diagnostics: [{ kind: 'selected-warning', level: 'warning', message: 'selected warning' }],
    }),
  })
  const rejected = defineProjectAdapter({
    ...customAdapter,
    id: 'rejected',
    detect: () => ({
      confidence: 0.5,
      reasons: ['weak match'],
      diagnostics: [{ kind: 'rejected-warning', level: 'warning', message: 'rejected warning' }],
    }),
  })

  const result = resolveProjectAdapter({ project, builtInAdapters: [selected, rejected] })

  expect(result.adapter?.id).toBe('selected')
  expect(result.diagnostics).toEqual([
    expect.objectContaining({ kind: 'selected-warning', message: 'selected warning' }),
  ])
})

it('exposes diagnostics for malformed analysis plans', () => {
  const invalidPlan = { ...createPlan('invalid'), stages: [createPlan('invalid').stages[0]] }

  expect(validateAnalysisPlan(invalidPlan)).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: 'analysis-plan-invalid', level: 'error' }),
  ]))
})

it.each([
  ['explicit', { explicitAdapter: true }],
  ['custom', { customAdapter: true }],
  ['builtin', { builtInAdapters: true }],
] as const)('validates %s adapter plans at runtime', (_source, options) => {
  const invalidAdapter = defineProjectAdapter({
    id: `invalid-${_source}`,
    version: '1.0.0',
    confidence: 1,
    detect: () => ({ confidence: 1, reasons: ['test'] }),
    createPlan: () => ({
      ...createPlan(`invalid-${_source}`),
      stages: [{ ...createPlan(`invalid-${_source}`).stages[0], command: { executable: 'sh', args: ['-c', 'unsafe'], shell: true } }],
    } as AnalysisPlan),
  })

  expect(() => resolveProjectAdapter({
    project,
    ...(options.explicitAdapter ? { explicitAdapter: invalidAdapter } : {}),
    ...(options.customAdapter ? { customAdapter: invalidAdapter } : {}),
    ...(options.builtInAdapters ? { builtInAdapters: [invalidAdapter] } : {}),
  })).toThrow(/analysis plan/i)
})

it.each([
  ['explicit', { explicitAdapter: true }],
  ['custom', { customAdapter: true }],
  ['builtin', { builtInAdapters: true }],
] as const)('validates every plan created by the resolved %s adapter', (_source, options) => {
  let createPlanCalls = 0
  const statefulAdapter = defineProjectAdapter({
    id: `stateful-${_source}`,
    version: '1.0.0',
    confidence: 1,
    detect: () => ({ confidence: 1, reasons: ['test'] }),
    createPlan: () => {
      createPlanCalls += 1
      if (createPlanCalls === 1)
        return createPlan(`stateful-${_source}`)
      return {
        ...createPlan(`stateful-${_source}`),
        stages: createPlan(`stateful-${_source}`).stages.map(stage => ({
          ...stage,
          command: { ...stage.command, shell: true },
        })),
      } as unknown as AnalysisPlan
    },
  })

  const result = resolveProjectAdapter({
    project,
    ...(options.explicitAdapter ? { explicitAdapter: statefulAdapter } : {}),
    ...(options.customAdapter ? { customAdapter: statefulAdapter } : {}),
    ...(options.builtInAdapters ? { builtInAdapters: [statefulAdapter] } : {}),
  })

  expect(result.adapter).toEqual(expect.objectContaining({
    id: statefulAdapter.id,
    version: statefulAdapter.version,
    detect: statefulAdapter.detect,
  }))
  expect(() => result.adapter?.createPlan(project)).toThrow(/analysis plan/i)
})
