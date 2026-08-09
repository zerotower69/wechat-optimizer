export type DiagnosticLevel = 'info' | 'warning' | 'error'
export type DiagnosticKind = 'virtual-module' | 'undefined-placement' | 'strategy-conflict' | 'source-mapping' | 'configuration' | 'adapter-conflict' | 'adapter-not-found' | (string & {})

export interface DiagnosticInput {
  kind: DiagnosticKind
  level?: DiagnosticLevel
  moduleId?: string
  message?: string
  context?: Record<string, unknown>
  suggestion?: string
}

export interface Diagnostic {
  id: string
  kind: DiagnosticKind
  level: DiagnosticLevel
  moduleId?: string
  message: string
  context?: Record<string, unknown>
  suggestion?: string
}

export interface DiagnosticFilter {
  kinds?: readonly DiagnosticKind[]
  levels?: readonly DiagnosticLevel[]
}

const unresolvedKinds = new Set<DiagnosticKind>(['virtual-module', 'undefined-placement', 'source-mapping'])

export function createDiagnostics(inputs: readonly DiagnosticInput[]): Diagnostic[] {
  const diagnostics = new Map<string, Diagnostic>()
  for (const input of inputs) {
    const id = createDiagnosticId(input)
    if (diagnostics.has(id))
      continue
    diagnostics.set(id, {
      id,
      kind: input.kind,
      level: unresolvedKinds.has(input.kind) ? 'warning' : input.level ?? 'info',
      moduleId: input.moduleId,
      message: input.message ?? createDefaultMessage(input),
      context: input.context,
      suggestion: input.suggestion,
    })
  }
  return [...diagnostics.values()]
}

export function filterDiagnostics(diagnostics: readonly Diagnostic[], filter: DiagnosticFilter = {}): Diagnostic[] {
  return diagnostics.filter((diagnostic) => {
    if (filter.kinds?.length && !filter.kinds.includes(diagnostic.kind))
      return false
    if (filter.levels?.length && !filter.levels.includes(diagnostic.level))
      return false
    return true
  })
}

export function createDiagnosticId(input: Pick<DiagnosticInput, 'kind' | 'moduleId' | 'message'>): string {
  const subject = input.moduleId ?? input.message ?? 'unknown'
  return `${input.kind}:${subject}`
}

function createDefaultMessage(input: DiagnosticInput): string {
  if (input.kind === 'virtual-module')
    return `Skipped unresolved virtual module: ${input.moduleId ?? 'unknown'}.`
  if (input.kind === 'undefined-placement')
    return `Skipped unresolved placement: ${input.moduleId ?? 'unknown'}.`
  return `Optimizer diagnostic: ${input.kind}.`
}
