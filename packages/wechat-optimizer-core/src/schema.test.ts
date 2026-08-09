import type { AnalysisOption } from './index'
import { expect, it } from 'vitest'
import { defineAnalysisOption, defineBuildSettings } from './index'

it('defines serializable build settings with a two-stage budget', () => {
  const settings = defineBuildSettings({
    baseline: { executable: 'pnpm', args: ['build'], shell: false },
    optimized: { executable: 'pnpm', args: ['build:optimized'], shell: false },
    budgets: { totalBytes: 1024, growthPercent: 2 },
  })

  expect(JSON.parse(JSON.stringify(settings))).toEqual(settings)
  expect(settings.baseline.shell).toBe(false)
  expect(settings.budgets?.totalBytes).toBe(1024)
})

it('preserves semantic metadata for analysis options', () => {
  const option: AnalysisOption<boolean> = defineAnalysisOption({
    key: 'optimizer.enabled',
    label: 'Enable optimizer',
    description: 'Whether optimization is enabled.',
    purpose: 'Control the optimization stage.',
    applicableProjects: ['uni-app'],
    defaultValue: false,
    stage: 'optimized-build',
    conflicts: ['optimizer.disabled'],
    sideEffects: ['Changes generated output.'],
    risks: ['May change package boundaries.'],
    examples: [true],
  })

  expect(option.defaultValue).toBe(false)
  expect(option.stage).toBe('optimized-build')
  expect(option.examples).toEqual([true])
})
