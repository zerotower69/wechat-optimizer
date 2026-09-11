import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { createNodeRuntimeEnvironment, resolveNodeRuntimeExecutable, resolveProjectNodeRuntime } from './node-runtime'

const temporaryRoots: string[] = []
afterEach(() => {
  for (const root of temporaryRoots.splice(0))
    fs.rmSync(root, { recursive: true, force: true })
})

it('uses the newest installed patch from the requested Node major', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'node-runtime-project-'))
  const nvmDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'node-runtime-nvm-'))
  temporaryRoots.push(root, nvmDirectory)
  fs.writeFileSync(path.join(root, '.nvmrc'), 'v14.18.1')
  fs.writeFileSync(path.join(nvmDirectory, 'nvm.sh'), '')
  for (const version of ['14.17.0', '14.21.3', '16.20.2']) {
    const binDirectory = path.join(nvmDirectory, 'versions', 'node', `v${version}`, 'bin')
    fs.mkdirSync(binDirectory, { recursive: true })
    fs.writeFileSync(path.join(binDirectory, 'node'), '')
  }

  const runtime = resolveProjectNodeRuntime(root, { NVM_DIR: nvmDirectory, PATH: '/usr/bin' })

  expect(runtime).toMatchObject({ requestedVersion: '14.18.1', resolvedVersion: '14.21.3', source: '.nvmrc', status: 'ready', nvmInstalled: true, exact: false })
  expect(createNodeRuntimeEnvironment(runtime, { PATH: '/usr/bin' })).toEqual({ PATH: `${runtime.binDirectory}${path.delimiter}/usr/bin` })
  fs.writeFileSync(path.join(runtime.binDirectory!, 'npm'), '')
  expect(resolveNodeRuntimeExecutable(runtime, 'npm')).toBe(path.join(runtime.binDirectory!, 'npm'))
})

it('reports a missing NVM installation before build analysis', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'node-runtime-project-'))
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'node-runtime-home-'))
  temporaryRoots.push(root, home)
  fs.writeFileSync(path.join(root, '.nvmrc'), '14')

  expect(resolveProjectNodeRuntime(root, { HOME: home })).toMatchObject({
    requestedVersion: '14',
    nvmInstalled: false,
    status: 'missing-nvm',
  })
})

it('detects package engines and reports an installable missing version', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'node-runtime-project-'))
  const nvmDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'node-runtime-nvm-'))
  temporaryRoots.push(root, nvmDirectory)
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ engines: { node: '>=16 <17' } }))
  fs.writeFileSync(path.join(nvmDirectory, 'nvm.sh'), '')

  expect(resolveProjectNodeRuntime(root, { NVM_DIR: nvmDirectory })).toMatchObject({
    requestedVersion: '16',
    source: 'package.json#engines.node',
    status: 'missing-version',
  })
})
