import { expect, it } from 'vitest'
import { createDiagnostics, filterDiagnostics } from './diagnostics'

it('keeps unresolved virtual modules as warnings', () => {
  const diagnostics = createDiagnostics([{ kind: 'virtual-module', moduleId: 'uniComponent://x' }])
  expect(diagnostics[0]).toMatchObject({ level: 'warning', kind: 'virtual-module' })
})

it('deduplicates stable identifiers and filters diagnostics by kind and level', () => {
  const diagnostics = createDiagnostics([
    { kind: 'virtual-module', moduleId: 'uniComponent://x', context: { importer: 'a' } },
    { kind: 'virtual-module', moduleId: 'uniComponent://x', context: { importer: 'b' } },
    { kind: 'strategy-conflict', message: 'first strategy wins', level: 'warning' },
  ])

  expect(diagnostics).toHaveLength(2)
  expect(filterDiagnostics(diagnostics, { kinds: ['virtual-module'], levels: ['warning'] })).toHaveLength(1)
})
