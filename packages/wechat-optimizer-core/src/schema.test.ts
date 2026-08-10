import type { AnalysisOption } from './index'
import { expect, it } from 'vitest'
import { compareAnalysisBudgets, defineAnalysisOption, defineBuildSettings } from './index'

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

it('validates build paths and mutation flags while preserving serializable settings', () => {
  const settings = defineBuildSettings({
    baseline: { executable: 'pnpm', args: ['build'], shell: false, outputDirectory: 'dist/baseline', cwd: '.', environment: { MODE: 'baseline' } },
    optimized: { executable: 'pnpm', args: ['build:optimized'], shell: false, outputDirectory: 'dist/optimized', cwd: '.', environment: { MODE: 'optimized' } },
    budgets: { totalBytes: 1000, warningBytes: 800, packageBytes: { 'pages-home': 500 } },
    mcp: { allowMutations: true, allowGitMutations: false },
  })

  expect(settings.baseline.outputDirectory).toBe('dist/baseline')
  expect(settings.mcp).toEqual({ allowMutations: true, allowGitMutations: false })
  expect(JSON.parse(JSON.stringify(settings))).toEqual(settings)
})

it('compares total, growth and package budgets with warning and hard-limit statuses', () => {
  const result = compareAnalysisBudgets(
    { totalBytes: 1100, warningBytes: 900, growthPercent: 5, packageBytes: { main: 600, client: 300 } },
    { baselineTotalBytes: 1000, optimizedTotalBytes: 1060, packages: { main: 620, client: 280 } },
  )

  expect(result.status).toBe('failed')
  expect(result.total).toMatchObject({ status: 'warning', actual: 1060, limit: 1100, warning: 900 })
  expect(result.growth).toMatchObject({ status: 'failed', actual: 6, limit: 5 })
  expect(result.packages).toEqual([
    { name: 'client', actual: 280, limit: 300, status: 'passed' },
    { name: 'main', actual: 620, limit: 600, status: 'failed' },
  ])
})
