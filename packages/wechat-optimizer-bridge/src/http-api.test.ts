import type { BridgeServer } from './server'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { optimizerReportCacheDirectory, writeMcpHeartbeat } from '@kaitow/wechat-optimizer-core'
import { afterEach, expect, it } from 'vitest'
import { AnalysisManager } from './analysis-orchestrator'
import { startBridgeServer } from './server'

const roots: string[] = []
afterEach(() => roots.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true })))

function createFixture(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-bridge-api-'))
  roots.push(root)
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0', packageManager: 'pnpm@10.32.1', dependencies: { vue: '^3.4.0' } }))
  fs.writeFileSync(path.join(root, 'pages.json'), JSON.stringify({ pages: [{ path: 'pages/index/index' }], subPackages: [{ root: 'pages-client' }] }))
  fs.mkdirSync(path.join(root, 'pages-client'), { recursive: true })
  fs.writeFileSync(path.join(root, 'pages-client/package.json'), JSON.stringify({ name: 'pages-client', version: '0.1.0' }))
  fs.mkdirSync(path.join(root, 'src'), { recursive: true })
  fs.writeFileSync(path.join(root, 'src/index.ts'), 'export const value = 1')
  return root
}

async function authorize(bridge: BridgeServer): Promise<string> {
  const pending = bridge.auth.request()
  const session = await (await fetch(`${bridge.url}/api/authorization/confirm`, { method: 'POST', body: JSON.stringify({ code: pending.code }) })).json() as { token: string }
  return session.token
}

it('keeps authorization codes out of HTTP responses', async () => {
  const bridge = await startBridgeServer({ root: createFixture(), watch: false })
  try {
    const response = await fetch(`${bridge.url}/api/authorization/request`, { method: 'POST' })
    const body = await response.json() as Record<string, unknown>
    expect(body).toMatchObject({ status: 'pending' })
    expect(body).not.toHaveProperty('code')
  }
  finally {
    await bridge.close()
  }
})

it('rejects unrelated localhost origins and unauthenticated revocation', async () => {
  const bridge = await startBridgeServer({ root: createFixture(), watch: false })
  try {
    const foreign = await fetch(`${bridge.url}/api/health`, { headers: { Origin: 'http://127.0.0.1:9999' } })
    expect(foreign.status).toBe(403)
    const revoke = await fetch(`${bridge.url}/api/authorization/revoke`, { method: 'POST' })
    expect(revoke.status).toBe(401)
  }
  finally {
    await bridge.close()
  }
})

function createFakeSpawn(log: string[], failCommands: readonly string[] = []) {
  return (command: string, args: readonly string[]) => {
    log.push(`${command} ${args.join(' ')}`)
    const handlers: { error?: (error: Error) => void, spawn?: () => void } = {}
    queueMicrotask(() => {
      if (failCommands.includes(command)) {
        const error = new Error(`spawn ${command} ENOENT`) as NodeJS.ErrnoException
        error.code = 'ENOENT'
        handlers.error?.(error)
      }
      else {
        handlers.spawn?.()
      }
    })
    return {
      once(event: 'error' | 'spawn', listener: (error?: Error) => void) {
        if (event === 'error')
          handlers.error = listener
        else handlers.spawn = listener as () => void
        return undefined
      },
      unref() {},
    }
  }
}

it('exposes capability flags on the health endpoint', async () => {
  const root = createFixture()
  writeMcpHeartbeat(root, { pid: 42, startedAt: Date.now(), updatedAt: Date.now() })
  const bridge = await startBridgeServer({ root, watch: false })
  try {
    const health = await (await fetch(`${bridge.url}/api/health`)).json() as Record<string, unknown>
    expect(health.capabilities).toMatchObject({ project: true, report: true, sourceRead: true, sourceOpen: true, analysis: true })
    expect(health.mcp).toMatchObject({ status: 'available' })
    expect(health.protocolVersion).toBe('1')
  }
  finally {
    await bridge.close()
  }
})

it('reports a published analysis as fresh for the current manager fingerprint', async () => {
  const root = createFixture()
  const analysis = new AnalysisManager({
    root,
    fingerprint: 'current-fingerprint',
    analyzer: {
      measure: async () => ({}),
      graph: async () => ({}),
    },
  })
  analysis.cache.publish({ taskId: 'published-task', fingerprint: 'current-fingerprint', report: {}, files: {} })
  const bridge = await startBridgeServer({ root, watch: false, analysis })
  try {
    const token = await authorize(bridge)
    const response = await fetch(`${bridge.url}/api/analysis/status`, { headers: { Authorization: `Bearer ${token}` } })
    const status = await response.json() as { cache: { status: string } }
    expect(status.cache.status).toBe('fresh')
  }
  finally {
    await bridge.close()
  }
})

it('uses the current published run for overview size comparison', async () => {
  const root = createFixture()
  const before = { measurement: 'estimated' as const, totals: { size: 300, fileCount: 3 }, packages: [{ root: 'main', size: 300, fileCount: 3 }] }
  const after = { measurement: 'estimated' as const, totals: { size: 200, fileCount: 2 }, packages: [{ root: 'main', size: 200, fileCount: 2 }] }
  const analysis = new AnalysisManager({
    root,
    fingerprint: 'current-fingerprint',
    analyzer: {
      measure: async () => ({}),
      graph: async () => ({}),
    },
  })
  analysis.cache.publish({
    taskId: 'published-task',
    fingerprint: 'current-fingerprint',
    report: { before, after },
    files: {
      'wechat-size.before.json': before,
      'wechat-size.after.json': after,
    },
  })
  const bridge = await startBridgeServer({ root, watch: false, analysis })
  try {
    const response = await fetch(`${bridge.url}/api/report/summary`)
    const summary = await response.json() as { sizeComparison: { baselineTotalSize: number, optimizedTotalSize: number } | null }
    expect(summary.sizeComparison).toMatchObject({ baselineTotalSize: 300, optimizedTotalSize: 200 })
  }
  finally {
    await bridge.close()
  }
})

it('includes an existing optimized artifact preview in project inspection', async () => {
  const root = createFixture()
  fs.writeFileSync(path.join(root, 'inspector.config.ts'), 'export default { optimizer: {} }\n')
  fs.writeFileSync(path.join(root, 'vite.config.ts'), `import uni from '@dcloudio/vite-plugin-uni'\nexport default { plugins: [uni()] }\n`)
  const artifactDir = path.join(root, 'dist/build/mp-weixin')
  fs.mkdirSync(path.join(artifactDir, 'pages-client'), { recursive: true })
  fs.writeFileSync(path.join(artifactDir, 'app.json'), JSON.stringify({ pages: ['pages/index'], subPackages: [{ root: 'pages-client', pages: ['index'] }] }))
  fs.writeFileSync(path.join(artifactDir, 'app.js'), '12345')
  fs.writeFileSync(path.join(artifactDir, 'pages-client/index.js'), '1234567')
  const bridge = await startBridgeServer({ root, watch: false })
  try {
    const response = await fetch(`${bridge.url}/api/project/inspect`)
    const inspection = await response.json() as Record<string, any>

    expect(response.status).toBe(200)
    expect(inspection.configPath).toBe(path.join(root, 'inspector.config.ts'))
    expect(inspection.preview).toMatchObject({
      directory: 'dist/build/mp-weixin',
      measurement: 'estimated',
      fileCount: 3,
      packages: 1,
      subpackages: [{ root: 'pages-client', size: 7, fileCount: 1 }],
    })
    expect(inspection.preview.mainPackageSize).toBe(inspection.preview.size - 7)
  }
  finally {
    await bridge.close()
  }
})

it('starts analysis through the default manager and keeps config inspection read-only', async () => {
  const bridge = await startBridgeServer({ root: createFixture(), watch: false })
  try {
    const token = await authorize(bridge)
    const headers = { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' }
    const inspection = await (await fetch(`${bridge.url}/api/project/inspect`)).json() as { plan: unknown, revision: string }
    const start = await fetch(`${bridge.url}/api/analysis/start`, { method: 'POST', headers, body: JSON.stringify({ plan: inspection.plan, revision: inspection.revision }) })
    expect(start.status).toBe(202)
    const mutation = await fetch(`${bridge.url}/api/project/config`, { method: 'POST', headers, body: JSON.stringify({ plan: inspection.plan, revision: inspection.revision }) })
    expect(mutation.status).toBe(403)
  }
  finally {
    await bridge.close()
  }
})

it('blocks an NVM-managed analysis when the requested Node version is unavailable', async () => {
  const root = createFixture()
  fs.writeFileSync(path.join(root, '.nvmrc'), '99')
  fs.writeFileSync(path.join(root, 'package-lock.json'), '{}')
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({
    name: 'legacy-uniapp',
    version: '1.0.0',
    scripts: { 'build:prod': 'npm run build_prod:mp-weixin', 'build_prod:mp-weixin': 'cross-env UNI_PLATFORM=mp-weixin vue-cli-service uni-build' },
    dependencies: { '@dcloudio/vue-cli-plugin-uni': '2.0.0', 'webpack': '4.47.0', 'vue': '2.6.14' },
  }))
  const bridge = await startBridgeServer({ root, watch: false })
  try {
    const token = await authorize(bridge)
    const headers = { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' }
    const inspectionResponse = await fetch(`${bridge.url}/api/project/inspect`)
    const inspection = await inspectionResponse.json() as { plan: unknown, revision: string, nodeRuntime: { status: string } }
    expect(inspection.nodeRuntime.status).toBe('missing-version')

    const start = await fetch(`${bridge.url}/api/analysis/run`, { method: 'POST', headers, body: JSON.stringify({ plan: inspection.plan, revision: inspection.revision }) })
    expect(start.status).toBe(409)
    await expect(start.json()).resolves.toMatchObject({ error: 'node-runtime-unavailable' })
  }
  finally {
    await bridge.close()
  }
})

it('requires a server-issued config preview token before mutation', async () => {
  const bridge = await startBridgeServer({ root: createFixture(), watch: false, mutation: { allowMutations: true } })
  try {
    const token = await authorize(bridge)
    const headers = { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' }
    const inspection = await (await fetch(`${bridge.url}/api/project/inspect`)).json() as { plan: unknown, revision: string }
    const previewResponse = await fetch(`${bridge.url}/api/project/config`, { method: 'POST', headers, body: JSON.stringify({ preview: true, plan: inspection.plan, revision: inspection.revision }) })
    const preview = await previewResponse.json() as { previewToken: string }
    expect(previewResponse.status).toBe(200)
    expect(preview.previewToken).toEqual(expect.any(String))
    const applied = await fetch(`${bridge.url}/api/project/config`, { method: 'POST', headers, body: JSON.stringify({ confirmation: true, previewToken: preview.previewToken, plan: inspection.plan, revision: inspection.revision }) })
    expect(applied.status).toBe(201)
    const replay = await fetch(`${bridge.url}/api/project/config`, { method: 'POST', headers, body: JSON.stringify({ confirmation: true, previewToken: preview.previewToken, plan: inspection.plan, revision: inspection.revision }) })
    expect(replay.status).toBe(403)
  }
  finally {
    await bridge.close()
  }
})

it('filters strategy decisions by status and strategy name', async () => {
  const root = createFixture()
  fs.mkdirSync(path.join(root, optimizerReportCacheDirectory), { recursive: true })
  fs.writeFileSync(path.join(root, optimizerReportCacheDirectory, 'strategy-decisions.json'), JSON.stringify([
    { strategyName: 'shared', id: 'decision-1', packageName: '@scope/shared', result: { chunk: 'pages-client' } },
    { strategyName: 'copy', id: 'decision-2', packageName: '@scope/other', result: { conflict: { type: 'multi-subpackage', message: 'conflicting subpackage targets' } } },
  ]))
  const bridge = await startBridgeServer({ root, watch: false })
  try {
    const all = await (await fetch(`${bridge.url}/api/report/decisions`)).json() as { decisions: unknown[] }
    expect(all.decisions).toHaveLength(2)
    const filtered = await (await fetch(`${bridge.url}/api/report/decisions?status=conflict`)).json() as { decisions: Array<{ packageName: string, status: string }> }
    expect(filtered.decisions).toHaveLength(1)
    expect(filtered.decisions[0]).toMatchObject({ packageName: '@scope/other', strategyName: 'copy', status: 'conflict' })
  }
  finally {
    await bridge.close()
  }
})

it('exposes inspection, adapters, status, report, logs, and guarded mutations', async () => {
  const bridge = await startBridgeServer({ root: createFixture(), watch: false })
  try {
    const inspect = await fetch(`${bridge.url}/api/project/inspect`)
    expect(inspect.status).toBe(200)
    expect((await inspect.json()).project).toBeDefined()
    expect((await fetch(`${bridge.url}/api/adapters`)).status).toBe(200)

    const unauthorized = await fetch(`${bridge.url}/api/analysis/run`, {
      method: 'POST',
      body: JSON.stringify({ command: 'rm -rf /', env: { SECRET: 'leak' } }),
    })
    expect(unauthorized.status).toBe(401)

    const pending = bridge.auth.request()
    const session = await (await fetch(`${bridge.url}/api/authorization/confirm`, {
      method: 'POST',
      body: JSON.stringify({ code: pending.code }),
    })).json() as { token: string }
    const headers = { Authorization: `Bearer ${session.token}` }
    const invalid = await fetch(`${bridge.url}/api/analysis/run`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ revision: 'wrong', plan: { command: 'node' } }),
    })
    expect(invalid.status).toBe(409)

    expect((await fetch(`${bridge.url}/api/analysis/logs`, { headers })).status).toBe(200)
    expect((await fetch(`${bridge.url}/api/analysis/report`, { headers })).status).toBe(404)
  }
  finally {
    await bridge.close()
  }
})

it('returns a normalized visualization model for a report stage', async () => {
  const root = createFixture()
  fs.mkdirSync(path.join(root, optimizerReportCacheDirectory), { recursive: true })
  fs.writeFileSync(path.join(root, optimizerReportCacheDirectory, 'dependency-graph.after.json'), JSON.stringify({
    stage: 'after',
    nodes: [
      { id: 'src/index.ts', normalizedId: 'src/index.ts', scope: 'main' },
      { id: 'node_modules/demo/index.js', normalizedId: 'demo/index.js', nodeModulePackage: 'demo', subpackageRoot: 'pages-client' },
    ],
    links: [{ source: 'src/index.ts', target: 'node_modules/demo/index.js', referenceType: 'static' }],
    diagnostics: [],
  }))
  const bridge = await startBridgeServer({ root, watch: false })
  try {
    const response = await fetch(`${bridge.url}/api/report/stage/after`)
    const stage = await response.json() as Record<string, any>
    expect(response.status).toBe(200)
    expect(stage).toMatchObject({
      stage: 'after',
      summary: { nodes: 2, links: 1, packages: 1, subpackages: 1 },
    })
    expect(stage.nodes[1]).toMatchObject({
      id: 'node_modules/demo/index.js',
      label: 'demo/index.js',
      packageName: 'demo',
      subpackage: 'pages-client',
    })
  }
  finally {
    await bridge.close()
  }
})

it('describes a subpackage by package name', async () => {
  const bridge = await startBridgeServer({ root: createFixture(), watch: false })
  try {
    const data = await (await fetch(`${bridge.url}/api/project/package?packageName=pages-client`)).json() as Record<string, unknown>
    expect(data).toMatchObject({ found: true, scope: 'subpackage', root: 'pages-client', name: 'pages-client', version: '0.1.0', packageJson: 'pages-client/package.json' })
    const missing = await (await fetch(`${bridge.url}/api/project/package?packageName=unknown`)).json() as Record<string, unknown>
    expect(missing.found).toBe(false)
  }
  finally {
    await bridge.close()
  }
})

it('lists dependencies, resolves npm versions, and guards package installation', async () => {
  const runs: Array<{ command: string, args: readonly string[] }> = []
  const registryFetch = async () => new Response(JSON.stringify({
    'name': 'vue',
    'dist-tags': { latest: '3.6.0' },
    'versions': { '3.5.0': {}, '3.6.0': {} },
  }), { status: 200 })
  const bridge = await startBridgeServer({
    root: createFixture(),
    watch: false,
    dependency: {
      allowInstall: true,
      fetch: registryFetch,
      run: async (command, args) => {
        runs.push({ command, args })
        return { exitCode: 0, stdout: 'installed', stderr: '' }
      },
    },
  })
  try {
    expect((await fetch(`${bridge.url}/api/project/dependencies`)).status).toBe(401)
    const headers = { Authorization: `Bearer ${await authorize(bridge)}` }
    const manifest = await (await fetch(`${bridge.url}/api/project/dependencies`, { headers })).json() as Record<string, any>
    expect(manifest).toMatchObject({ packageManager: 'pnpm', installEnabled: true })
    expect(manifest.dependencies[0]).toMatchObject({ name: 'vue', current: '^3.4.0', section: 'dependencies' })

    const versions = await (await fetch(`${bridge.url}/api/project/dependencies/versions/vue`, { headers })).json() as Record<string, any>
    expect(versions).toMatchObject({ latest: '3.6.0', versions: ['3.6.0', '3.5.0'] })

    const compatibility = await (await fetch(`${bridge.url}/api/project/dependencies/compatibility/vue/3.6.0`, { headers })).json() as Record<string, any>
    expect(compatibility).toMatchObject({ name: 'vue', version: '3.6.0', compatible: true, blocking: false, peers: [] })

    const install = await fetch(`${bridge.url}/api/project/dependencies/install`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'vue', version: '3.6.0', section: 'dependencies', confirmation: 'vue@3.6.0' }),
    })
    expect(install.status).toBe(200)
    expect(runs[0]).toEqual({ command: 'pnpm', args: ['add', 'vue@3.6.0', '--save-exact'] })
  }
  finally {
    await bridge.close()
  }
})

it('keeps package installation disabled unless explicitly enabled', async () => {
  const bridge = await startBridgeServer({ root: createFixture(), watch: false })
  try {
    const headers = { Authorization: `Bearer ${await authorize(bridge)}` }
    const response = await fetch(`${bridge.url}/api/project/dependencies/install`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'vue', version: '3.6.0', section: 'dependencies', confirmation: 'vue@3.6.0' }),
    })
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ error: 'package-install-disabled' })
  }
  finally {
    await bridge.close()
  }
})

it('requires authorization before opening source files', async () => {
  const bridge = await startBridgeServer({ root: createFixture(), watch: false })
  try {
    const response = await fetch(`${bridge.url}/api/source/open`, { method: 'POST', body: JSON.stringify({ path: 'src/index.ts' }) })
    expect(response.status).toBe(401)
  }
  finally {
    await bridge.close()
  }
})

it('opens source files in the preferred editor and falls back to the system editor', async () => {
  const root = createFixture()
  const calls: string[] = []
  const bridge = await startBridgeServer({ root, watch: false, spawn: createFakeSpawn(calls, ['code']) as never })
  try {
    const token = await authorize(bridge)
    const response = await fetch(`${bridge.url}/api/source/open`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ path: 'src/index.ts', line: 1, column: 14 }),
    })
    const result = await response.json() as Record<string, unknown>
    expect(response.status).toBe(200)
    expect(result).toMatchObject({ opened: true, mode: 'system', fallback: true, path: 'src/index.ts', line: 1, column: 14 })
    expect(calls[0]).toContain('code --goto')
    expect(calls[1]).toContain('open ')
  }
  finally {
    await bridge.close()
  }
})

it('rejects opening source files when allowOpen is disabled', async () => {
  const bridge = await startBridgeServer({ root: createFixture(), watch: false, source: { allowOpen: false } })
  try {
    const token = await authorize(bridge)
    const response = await fetch(`${bridge.url}/api/source/open`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ path: 'src/index.ts' }),
    })
    expect(response.status).toBe(403)
  }
  finally {
    await bridge.close()
  }
})
