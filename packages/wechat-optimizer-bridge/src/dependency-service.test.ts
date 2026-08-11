import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DependencyService, readProjectDependencies } from './dependency-service'
import { resolveTerminalRegistry } from './npmrc'

const roots: string[] = []
afterEach(() => roots.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true })))

function createFixture(packageManager = 'pnpm@10.32.1') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wechat-dependencies-'))
  roots.push(root)
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({
    name: 'demo',
    version: '1.0.0',
    packageManager,
    dependencies: { vue: '^3.4.0' },
    devDependencies: { vitest: '^3.0.0' },
    optionalDependencies: { sharp: '^0.33.0' },
    peerDependencies: { typescript: '>=5' },
  }, null, 2))
  return root
}

function registryResponse(peerDependencies: Record<string, string> = {}, peerDependenciesMeta: Record<string, unknown> = {}) {
  return new Response(JSON.stringify({
    'name': 'vue',
    'dist-tags': { latest: '3.6.0' },
    'versions': { '3.6.0': { peerDependencies, peerDependenciesMeta } },
  }), { status: 200 })
}

function installPackage(root: string, name: string, version: string) {
  const directory = path.join(root, 'node_modules', name)
  fs.mkdirSync(directory, { recursive: true })
  fs.writeFileSync(path.join(directory, 'package.json'), JSON.stringify({ name, version }))
}

describe('project dependency service', () => {
  it('reads and groups dependencies from the root package.json', () => {
    const manifest = readProjectDependencies(createFixture())
    expect(manifest).toMatchObject({ project: { name: 'demo', version: '1.0.0' }, packageManager: 'pnpm' })
    expect(manifest.environment.nodeVersion).toBe(process.version)
    expect(manifest.dependencies.map(item => [item.name, item.section])).toEqual([
      ['vue', 'dependencies'],
      ['vitest', 'devDependencies'],
      ['sharp', 'optionalDependencies'],
      ['typescript', 'peerDependencies'],
    ])
  })

  it('detects the terminal registry using npm configuration precedence', () => {
    const root = createFixture()
    fs.writeFileSync(path.join(root, '.npmrc'), 'registry=https://project.example.com/')
    expect(resolveTerminalRegistry(root, { env: { NPM_CONFIG_REGISTRY: 'https://environment.example.com/' }, homeDir: root })).toMatchObject({
      url: 'https://environment.example.com',
      source: 'environment',
    })
    expect(resolveTerminalRegistry(root, { env: {}, homeDir: root })).toMatchObject({
      url: 'https://project.example.com',
      source: 'project-npmrc',
      configFile: '.npmrc',
    })
  })

  it('falls back to the user npmrc when the project has no default registry', () => {
    const root = createFixture()
    fs.writeFileSync(path.join(root, '.npmrc'), '@xiaoe:registry=https://scope.example.com/')
    fs.writeFileSync(path.join(root, 'user.npmrc'), 'registry=https://user.example.com/')
    expect(resolveTerminalRegistry(root, { env: { NPM_CONFIG_USERCONFIG: path.join(root, 'user.npmrc') }, homeDir: root })).toMatchObject({
      url: 'https://user.example.com',
      source: 'user-npmrc',
      configFile: '~/.npmrc',
    })
  })

  it('loads and semver-sorts versions from the npm registry', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      'name': 'vue',
      'dist-tags': { latest: '3.6.0', next: '4.0.0-beta.2' },
      'versions': { '3.5.2': {}, '4.0.0-beta.2': {}, '3.6.0': {}, 'invalid': {} },
      'time': { modified: '2026-08-01T00:00:00.000Z' },
    }), { status: 200 }))
    const service = new DependencyService({ root: createFixture(), fetch: fetcher as typeof fetch })
    const result = await service.versions('vue')
    expect(result).toMatchObject({ name: 'vue', latest: '3.6.0', tags: { latest: '3.6.0', next: '4.0.0-beta.2' } })
    expect(result.versions).toEqual(['4.0.0-beta.2', '3.6.0', '3.5.2'])
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('resolves default and scoped registries from the project npmrc', async () => {
    const root = createFixture()
    const packageJsonPath = path.join(root, 'package.json')
    const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) as { dependencies: Record<string, string> }
    packageJson.dependencies['@xiaoe/private-ui'] = '^1.0.0'
    fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson, null, 2))
    fs.writeFileSync(path.join(root, '.npmrc'), [
      'registry=https://registry.npmmirror.com/',
      '@xiaoe:registry=https://packages.example.com/npm/',
      '//packages.example.com/npm/:_authToken=test-token',
    ].join('\n'))
    const requests: Array<{ url: string, authorization?: string }> = []
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      requests.push({ url: String(input), authorization: new Headers(init?.headers).get('authorization') ?? undefined })
      return new Response(JSON.stringify({ 'dist-tags': { latest: '1.2.0' }, 'versions': { '1.2.0': {} } }), { status: 200 })
    })
    const service = new DependencyService({ root, fetch: fetcher as typeof fetch })

    const manifest = service.manifest()
    expect(manifest.npmrc).toBe('.npmrc')
    expect(manifest.dependencies.find(item => item.name === 'vue')?.registry).toMatchObject({ url: 'https://registry.npmmirror.com', source: 'project-npmrc' })
    expect(manifest.dependencies.find(item => item.name === '@xiaoe/private-ui')?.registry).toMatchObject({ url: 'https://packages.example.com/npm', scope: '@xiaoe', configFile: '.npmrc' })

    const versions = await service.versions('@xiaoe/private-ui')
    expect(versions.registry).toMatchObject({ url: 'https://packages.example.com/npm', scope: '@xiaoe' })
    expect(requests).toEqual([{ url: 'https://packages.example.com/npm/%40xiaoe%2Fprivate-ui', authorization: 'Bearer test-token' }])
  })

  it('includes npmrc changes in the dependency manifest revision', () => {
    const root = createFixture()
    const before = readProjectDependencies(root).revision
    fs.writeFileSync(path.join(root, '.npmrc'), 'registry=https://registry.npmmirror.com/')
    expect(readProjectDependencies(root).revision).not.toBe(before)
  })

  it('installs only a declared dependency and registry version after explicit confirmation', async () => {
    const calls: Array<{ command: string, args: readonly string[], cwd: string }> = []
    const service = new DependencyService({
      root: createFixture(),
      fetch: async () => new Response(JSON.stringify({ 'name': 'vue', 'dist-tags': { latest: '3.6.0' }, 'versions': { '3.6.0': {} } }), { status: 200 }),
      run: async (command, args, cwd) => {
        calls.push({ command, args, cwd })
        return { exitCode: 0, stdout: 'installed', stderr: '' }
      },
    })
    const result = await service.install({ name: 'vue', version: '3.6.0', section: 'dependencies', confirmation: 'vue@3.6.0' })
    expect(calls[0]).toMatchObject({ command: 'pnpm', args: ['add', 'vue@3.6.0', '--save-exact'] })
    expect(result).toMatchObject({ installed: true, packageManager: 'pnpm', name: 'vue', version: '3.6.0' })
  })

  it('reports compatible installed and declared peer dependencies', async () => {
    const root = createFixture()
    installPackage(root, 'typescript', '5.9.2')
    const service = new DependencyService({ root, fetch: async () => registryResponse({ typescript: '^5.8.0', vitest: '^3.0.0' }) })
    await expect(service.compatibility('vue', '3.6.0')).resolves.toMatchObject({
      compatible: true,
      blocking: false,
      peers: [
        { name: 'typescript', installedVersion: '5.9.2', status: 'compatible' },
        { name: 'vitest', declaredRange: '^3.0.0', status: 'compatible' },
      ],
    })
  })

  it('blocks required missing and incompatible peers but permits missing optional peers', async () => {
    const root = createFixture()
    installPackage(root, '@scope/core', '1.2.0')
    const service = new DependencyService({
      root,
      fetch: async () => registryResponse(
        { '@scope/core': '^2.0.0', 'react': '^19.0.0', 'eslint': '^9.0.0' },
        { eslint: { optional: true } },
      ),
    })
    const result = await service.compatibility('vue', '3.6.0')
    expect(result).toMatchObject({ compatible: false, blocking: true })
    expect(result.peers).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: '@scope/core', installedVersion: '1.2.0', status: 'incompatible' }),
      expect.objectContaining({ name: 'react', status: 'missing', optional: false }),
      expect.objectContaining({ name: 'eslint', status: 'missing', optional: true }),
    ]))
  })

  it('rejects installation when required peer dependencies are incompatible', async () => {
    const run = vi.fn()
    const service = new DependencyService({ root: createFixture(), fetch: async () => registryResponse({ react: '^19.0.0' }), run })
    await expect(service.install({ name: 'vue', version: '3.6.0', section: 'dependencies', confirmation: 'vue@3.6.0' })).rejects.toMatchObject({
      code: 'peer-dependency-incompatible',
      status: 409,
      details: { blocking: true },
    })
    expect(run).not.toHaveBeenCalled()
  })

  it('rejects undeclared packages, unknown versions, and missing confirmation', async () => {
    const run = vi.fn()
    const service = new DependencyService({
      root: createFixture(),
      fetch: async () => new Response(JSON.stringify({ 'name': 'vue', 'dist-tags': { latest: '3.6.0' }, 'versions': { '3.6.0': {} } }), { status: 200 }),
      run,
    })
    await expect(service.install({ name: 'react', version: '19.0.0', section: 'dependencies', confirmation: 'react@19.0.0' })).rejects.toMatchObject({ code: 'dependency-not-declared' })
    await expect(service.install({ name: 'vue', version: '9.0.0', section: 'dependencies', confirmation: 'vue@9.0.0' })).rejects.toMatchObject({ code: 'version-not-found' })
    await expect(service.install({ name: 'vue', version: '3.6.0', section: 'dependencies', confirmation: '' })).rejects.toMatchObject({ code: 'install-confirmation-required' })
    expect(run).not.toHaveBeenCalled()
  })
})
