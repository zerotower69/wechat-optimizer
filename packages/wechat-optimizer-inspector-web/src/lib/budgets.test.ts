import { describe, expect, it } from 'vitest'
import { budgetTone, summarizeBudgetStatus } from './budgets'

describe('budget presentation', () => {
  it('summarizes hard failures before warnings and marks measurement provenance', () => {
    expect(summarizeBudgetStatus({ status: 'failed', measurement: 'estimated' })).toEqual({ label: '超出硬限制', tone: 'danger', measurement: 'estimated' })
    expect(budgetTone('warning')).toBe('warning')
    expect(budgetTone('passed')).toBe('success')
  })
})
