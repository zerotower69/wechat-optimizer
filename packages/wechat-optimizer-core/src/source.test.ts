import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { assertAllowedSourcePath, readSourceFile, resolveSourceLocation } from './source'

const fixtures: string[] = []
afterEach(() => fixtures.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true })))

function createFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-source-'))
  fixtures.push(root)
  fs.mkdirSync(path.join(root, 'node_modules/@scope/ui'), { recursive: true })
  fs.writeFileSync(path.join(root, 'node_modules/@scope/ui/package.json'), JSON.stringify({ name: '@scope/ui', version: '1.2.0' }))
  fs.writeFileSync(path.join(root, 'node_modules/@scope/ui/index.js'), 'export default 1\n')
  fs.mkdirSync(path.join(root, 'src'), { recursive: true })
  fs.writeFileSync(path.join(root, 'src/index.ts'), 'first\nsecond\nthird\nfourth\n')
  return root
}

it('maps a graph node to a relative source file and package version', () => {
  const root = createFixture()
  const result = resolveSourceLocation({ root, nodeId: 'node_modules/@scope/ui/index.js' })

  expect(result).toMatchObject({ resolved: true, location: { path: 'node_modules/@scope/ui/index.js' } })
  expect(result.package?.version).toBe('1.2.0')
  expect(JSON.stringify(result)).not.toContain(root)
})

it('rejects paths outside the authorized project root', () => {
  const root = createFixture()
  expect(() => assertAllowedSourcePath({ root, path: '../secret.txt' })).toThrow(/outside/i)
})

it('reads a bounded line range', () => {
  const root = createFixture()
  const result = readSourceFile({ root, path: 'src/index.ts', startLine: 2, endLine: 4 })

  expect(result.selectedRange).toEqual({ startLine: 2, endLine: 4 })
  expect(result.content).toBe('second\nthird\nfourth')
})

it('keeps unresolved virtual modules as a non-error result', () => {
  const root = createFixture()
  expect(resolveSourceLocation({ root, nodeId: 'uniComponent://not-a-source' })).toMatchObject({ resolved: false })
})
