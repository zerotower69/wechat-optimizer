export type BudgetTone = 'success' | 'warning' | 'danger'

export function budgetTone(status: 'passed' | 'warning' | 'failed'): BudgetTone {
  return status === 'failed' ? 'danger' : status === 'warning' ? 'warning' : 'success'
}

export function summarizeBudgetStatus(input: { status: 'passed' | 'warning' | 'failed', measurement: 'official' | 'estimated' }) {
  return {
    label: input.status === 'failed' ? '超出硬限制' : input.status === 'warning' ? '接近预算' : '预算内',
    tone: budgetTone(input.status),
    measurement: input.measurement,
  } as const
}
