import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { getOptimizerProject, getOptimizerReports } from './index'

const roots: string[] = []
afterEach(() => roots.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true })))

it('exposes project and report data without starting a Bridge server', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-mcp-'))
  roots.push(root)
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }))
  expect(getOptimizerProject({ root }).project.name).toBe('demo')
  expect(getOptimizerReports({ root }).stages).toEqual({})
})
