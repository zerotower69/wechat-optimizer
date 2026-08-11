import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { ensureInspectorConfig, inspectArtifactPreview, inspectProject, scanInspectorConfigs } from './project-inspection'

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

  it('summarizes an existing optimized artifact without running a build', async () => {
    const root = fs.mkdtempSync(path.join(process.env.TMPDIR ?? '/tmp', 'inspection-preview-'))
    temporaryRoots.push(root)
    const artifactDir = path.join(root, 'dist/build/mp-weixin')
    fs.mkdirSync(path.join(artifactDir, 'pages-extra'), { recursive: true })
    fs.writeFileSync(path.join(artifactDir, 'app.json'), JSON.stringify({ pages: ['pages/index'], subPackages: [{ root: 'pages-extra', pages: ['index'] }] }))
    fs.writeFileSync(path.join(artifactDir, 'app.js'), '12345')
    fs.writeFileSync(path.join(artifactDir, 'pages-extra/index.js'), '1234567')

    const preview = await inspectArtifactPreview({
      root,
      plan: {
        adapterId: 'test',
        adapterVersion: '1.0.0',
        projectRoot: root,
        stages: [
          { id: 'baseline', command: { executable: 'node', args: [], shell: false }, outputDirectory: 'dist/baseline' },
          { id: 'optimized', command: { executable: 'node', args: [], shell: false }, outputDirectory: 'dist/build/mp-weixin' },
        ],
      },
    })

    expect(preview).toMatchObject({
      directory: 'dist/build/mp-weixin',
      measurement: 'estimated',
      fileCount: 3,
      packages: 1,
      subpackages: [{ root: 'pages-extra', size: 7, fileCount: 1 }],
    })
    expect(preview?.size).toBeGreaterThan(12)
    expect(preview?.mainPackageSize).toBe(preview!.size - 7)
  })

  it('keeps the preview empty when no optimized artifact exists', async () => {
    const root = fs.mkdtempSync(path.join(process.env.TMPDIR ?? '/tmp', 'inspection-preview-missing-'))
    temporaryRoots.push(root)

    await expect(inspectArtifactPreview({
      root,
      plan: {
        adapterId: 'test',
        adapterVersion: '1.0.0',
        projectRoot: root,
        stages: [
          { id: 'baseline', command: { executable: 'node', args: [], shell: false }, outputDirectory: 'dist/baseline' },
          { id: 'optimized', command: { executable: 'node', args: [], shell: false }, outputDirectory: 'dist/build/mp-weixin' },
        ],
      },
    })).resolves.toBeUndefined()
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
