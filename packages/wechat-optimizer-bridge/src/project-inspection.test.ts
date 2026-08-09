import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { ensureInspectorConfig, inspectProject, scanInspectorConfigs } from './project-inspection'

const fixtureRoot = (name: string) => path.resolve(fileURLToPath(new URL(`../test/fixtures/${name}`, import.meta.url)))
const temporaryRoots: string[] = []
afterEach(() => temporaryRoots.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true })))

describe('project inspection', () => {
  it('returns adapter evidence, package manager, output directory, and config diagnostics', () => {
    const result = inspectProject({ root: fixtureRoot('uniapp-vite') })
    expect(result.adapter?.id).toBe('uniapp-vite')
    expect(result.plan?.stages.map(stage => stage.outputDirectory)).toEqual(['dist/build/mp-weixin', 'dist/build/mp-weixin'])
    expect(result.packageManager).toBe('pnpm')
    expect(result.config.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'config-missing' }),
    ]))
  })

  it('scans every supported config extension and rejects ambiguous projects', () => {
    const root = fs.mkdtempSync(path.join(process.env.TMPDIR ?? '/tmp', 'inspection-'))
    temporaryRoots.push(root)
    fs.writeFileSync(path.join(root, 'inspector.config.ts'), 'export default {}')
    fs.writeFileSync(path.join(root, 'inspector.config.mjs'), 'export default {}')
    expect(scanInspectorConfigs(root)).toEqual(['inspector.config.mjs', 'inspector.config.ts'])
    expect(() => inspectProject({ root })).toThrow(/multiple inspector config files/i)
  })

  it('creates a config atomically, never overwrites, and returns 409 on a creation race', () => {
    const root = fs.mkdtempSync(path.join(process.env.TMPDIR ?? '/tmp', 'inspection-'))
    temporaryRoots.push(root)
    const first = ensureInspectorConfig({ root })
    expect(first.status).toBe(201)
    expect(fs.existsSync(path.join(root, 'inspector.config.js'))).toBe(true)
    const existing = ensureInspectorConfig({ root })
    expect(existing.status).toBe(200)
    const racedRoot = fs.mkdtempSync(path.join(process.env.TMPDIR ?? '/tmp', 'inspection-'))
    temporaryRoots.push(racedRoot)
    const raced = ensureInspectorConfig({ root: racedRoot, beforeRename: () => fs.writeFileSync(path.join(racedRoot, 'inspector.config.ts'), 'export default {}') })
    expect(raced.status).toBe(409)
    expect(fs.readFileSync(path.join(racedRoot, 'inspector.config.ts'), 'utf8')).toContain('export default')
  })
})
