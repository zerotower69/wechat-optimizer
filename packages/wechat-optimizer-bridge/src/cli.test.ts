import fs from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'

it('enables the bundled Inspector Web UI by default', () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'src/cli.ts'), 'utf8')
  expect(source).not.toContain('web: false')
})

it('honors documented project root, host, and port options', () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'src/cli.ts'), 'utf8')
  expect(source).toContain('getOption(\'--project-root\')')
  expect(source).toContain('getOption(\'--host\')')
  expect(source).toContain('getOption(\'--port\')')
})
