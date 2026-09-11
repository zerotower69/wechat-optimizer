import type { NodeRuntimeServiceError } from './node-runtime-service'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { configureNodeRuntime } from './node-runtime-service'

const roots: string[] = []
afterEach(() => {
  vi.unstubAllEnvs()
  for (const root of roots.splice(0))
    fs.rmSync(root, { recursive: true, force: true })
})

it('installs a missing version through NVM and persists it to .nvmrc', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'node-runtime-service-project-'))
  const nvmDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'node-runtime-service-nvm-'))
  roots.push(root, nvmDirectory)
  fs.writeFileSync(path.join(root, 'package.json'), '{}')
  fs.writeFileSync(path.join(nvmDirectory, 'nvm.sh'), '')
  vi.stubEnv('NVM_DIR', nvmDirectory)
  const run = vi.fn(async () => {
    const bin = path.join(nvmDirectory, 'versions', 'node', 'v14.21.3', 'bin')
    fs.mkdirSync(bin, { recursive: true })
    fs.writeFileSync(path.join(bin, 'node'), '')
  })

  const runtime = await configureNodeRuntime({ root, version: '14.21.3', install: true, run })

  expect(run).toHaveBeenCalledOnce()
  expect(fs.readFileSync(path.join(root, '.nvmrc'), 'utf8')).toBe('v14.21.3\n')
  expect(runtime).toMatchObject({ status: 'ready', resolvedVersion: '14.21.3' })
})

it('rejects configuration when NVM is unavailable', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'node-runtime-service-project-'))
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'node-runtime-service-home-'))
  roots.push(root, home)
  fs.writeFileSync(path.join(root, 'package.json'), '{}')
  vi.stubEnv('HOME', home)
  vi.stubEnv('NVM_DIR', path.join(home, '.nvm'))

  await expect(configureNodeRuntime({ root, version: '14', install: true })).rejects.toMatchObject<NodeRuntimeServiceError>({ code: 'nvm-not-installed' })
})
