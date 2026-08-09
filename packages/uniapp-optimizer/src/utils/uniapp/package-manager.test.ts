import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { detectPackageManager } from './package-manager'

const temporaryDirectories: string[] = []

function createProject(files: Record<string, string> = {}) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uniapp-optimizer-'))
  temporaryDirectories.push(rootDir)
  for (const [file, content] of Object.entries(files)) {
    const filePath = path.join(rootDir, file)
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, content)
  }
  return rootDir
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

describe('detectPackageManager', () => {
  it('uses package.json packageManager before other signals', () => {
    const rootDir = createProject({
      'package.json': JSON.stringify({ packageManager: 'npm@10.9.8' }),
      'pnpm-lock.yaml': 'lockfileVersion: 9.0',
    })

    expect(detectPackageManager(rootDir)).toEqual({
      name: 'npm',
      version: '10.9.8',
      source: 'package-manager',
      rootDir,
      evidence: ['package.json#packageManager'],
    })
  })

  it('detects pnpm from workspace and virtual store files', () => {
    const rootDir = createProject({ 'pnpm-workspace.yaml': 'packages:\n  - packages/*\n' })
    fs.mkdirSync(path.join(rootDir, 'node_modules/.pnpm'), { recursive: true })

    expect(detectPackageManager(rootDir)).toMatchObject({
      name: 'pnpm',
      source: 'lockfile',
      evidence: ['pnpm-workspace.yaml'],
    })
  })

  it('detects npm and yarn from their lockfiles', () => {
    const npmRoot = createProject({ 'package-lock.json': '{}' })
    const yarnRoot = createProject({ 'yarn.lock': '' })

    expect(detectPackageManager(npmRoot).name).toBe('npm')
    expect(detectPackageManager(yarnRoot).name).toBe('yarn')
  })

  it('uses the package manager user agent as a last resort', () => {
    const rootDir = createProject()

    expect(detectPackageManager(rootDir, {
      npm_config_user_agent: 'pnpm/11.20.0 npm/? node/v22.22.0 darwin arm64',
    })).toMatchObject({
      name: 'pnpm',
      version: '11.20.0',
      source: 'environment',
    })
  })

  it('returns unknown when no project or environment evidence exists', () => {
    const rootDir = createProject()
    expect(detectPackageManager(rootDir, {})).toMatchObject({
      name: 'unknown',
      source: 'unknown',
    })
  })
})
