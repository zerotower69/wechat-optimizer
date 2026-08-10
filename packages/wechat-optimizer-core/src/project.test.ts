import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { readProjectManifest, resolveProjectBuildSettings } from './project'

const fixtures: string[] = []
afterEach(() => fixtures.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true })))

it('reads main and subpackage manifests without absolute paths', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-project-'))
  fixtures.push(root)
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }))
  fs.writeFileSync(path.join(root, 'pages.json'), JSON.stringify({ subPackages: [{ root: 'pages-client', pages: [] }] }))
  fs.mkdirSync(path.join(root, 'pages-client'), { recursive: true })
  fs.writeFileSync(path.join(root, 'pages-client/package.json'), JSON.stringify({ name: 'client', version: '1.2.0' }))

  const manifest = readProjectManifest(root)
  expect(manifest.packages.main.version).toBe('1.0.0')
  expect(manifest.packages.subpackages[0]?.packageJson).toBe('pages-client/package.json')
  expect(JSON.stringify(manifest)).not.toContain(root)
})

it('detects the package manager and returns field diagnostics for unreadable metadata', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-project-'))
  fixtures.push(root)
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }))
  fs.writeFileSync(path.join(root, 'pages.json'), '{')
  fs.writeFileSync(path.join(root, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0')

  const manifest = readProjectManifest(root)

  expect(manifest.packageManager).toBe('pnpm')
  expect(manifest.diagnostics).toContainEqual(expect.objectContaining({ field: 'pagesJson', level: 'warning' }))
  expect(JSON.stringify(manifest)).not.toContain(root)
})

it('resolves detected adapter stages with config overrides and relative paths', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-project-'))
  fixtures.push(root)
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }))

  const resolved = resolveProjectBuildSettings({
    root,
    detected: {
      id: 'uniapp-vite',
      confidence: 0.92,
      reasons: ['vite.config.ts'],
      stages: [
        { id: 'baseline', command: { executable: 'pnpm', args: ['build'], shell: false }, outputDirectory: 'dist/base' },
        { id: 'optimized', command: { executable: 'pnpm', args: ['build:optimized'], shell: false }, outputDirectory: 'dist/opt' },
      ],
    },
    config: { build: { baseline: { args: ['build:mp-weixin'] } } },
  })

  expect(resolved.adapter).toMatchObject({ id: 'uniapp-vite', confidence: 0.92, reasons: ['vite.config.ts'] })
  expect(resolved.settings.baseline.args).toEqual(['build:mp-weixin'])
  expect(resolved.settings.optimized.outputDirectory).toBe('dist/opt')
  expect(resolved.sources.adapter).toMatchObject({ source: 'detected' })
  expect(resolved.sources['baseline.args']).toMatchObject({ source: 'config' })
})
