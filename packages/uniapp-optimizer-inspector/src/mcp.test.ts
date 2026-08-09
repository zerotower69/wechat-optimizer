import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterEach, describe, expect, it } from 'vitest'
import { createInspectorMcpServer } from './mcp'

const temporaryDirectories: string[] = []

const beforeReport = {
  stage: 'before',
  nodes: [{ id: 'main-entry' }, { id: 'client-entry' }],
  links: [{ source: 'main-entry', target: 'client-entry', type: 'static' }],
}

const planReport = {
  stage: 'plan',
  nodes: [{ id: 'main-entry' }, { id: 'client-entry' }],
  links: [{ source: 'main-entry', target: 'client-entry', type: 'static' }],
}

const afterReport = {
  stage: 'after',
  nodes: [
    { id: 'main-entry', scope: 'main', isEntry: true },
    { id: 'swiper-module', scope: 'node-modules', nodeModulePackage: 'swiper' },
    { id: 'client-entry', scope: 'subpackages', subpackageRoot: 'pages-client', isEntry: true },
    { id: 'course-entry', scope: 'subpackages', subpackageRoot: 'pages-course', isEntry: true },
  ],
  links: [
    { source: 'main-entry', target: 'swiper-module', type: 'static' },
    { source: 'swiper-module', target: 'client-entry', type: 'static' },
    { source: 'course-entry', target: 'client-entry', type: 'static' },
  ],
  diagnostics: [{ code: 'cross-subpackage-static-reference', severity: 'warning' }],
}

const strategyDecisions = [{ packageName: 'swiper', strategyName: 'retain', result: { conflict: false } }]
const wechatBefore = { totals: { size: 100, fileCount: 2 }, packages: [] }
const wechatAfter = { totals: { size: 80, fileCount: 2 }, packages: [] }

function createReportFixture() {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-inspector-mcp-'))
  temporaryDirectories.push(projectRoot)
  const cacheDir = path.join(projectRoot, 'node_modules/.cache/zero-uniapp-optimizer')
  fs.mkdirSync(cacheDir, { recursive: true })
  fs.writeFileSync(path.join(cacheDir, 'dependency-graph.before.json'), JSON.stringify(beforeReport))
  fs.writeFileSync(path.join(cacheDir, 'dependency-graph.plan.json'), JSON.stringify(planReport))
  fs.writeFileSync(path.join(cacheDir, 'dependency-graph.after.json'), JSON.stringify(afterReport))
  fs.writeFileSync(path.join(cacheDir, 'strategy-decisions.json'), JSON.stringify(strategyDecisions))
  fs.writeFileSync(path.join(cacheDir, 'wechat-size.before.json'), JSON.stringify(wechatBefore))
  fs.writeFileSync(path.join(cacheDir, 'wechat-size.after.json'), JSON.stringify(wechatAfter))
  return { projectRoot, cacheDir }
}

async function connectMcp(projectRoot: string) {
  const server = createInspectorMcpServer(projectRoot)
  const client = new Client({ name: 'test-client', version: '1.0.0' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])
  return {
    client,
    close: async () => {
      await client.close()
      await server.close()
    },
  }
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

describe('createInspectorMcpServer', () => {
  it('exposes read-only graph and strategy tools with fixed report resources', async () => {
    const { projectRoot } = createReportFixture()
    const { client, close } = await connectMcp(projectRoot)

    try {
      const tools = await client.listTools()
      expect(tools.tools.map(tool => tool.name)).toEqual([
        'inspect_dependency_graph',
        'compare_optimization_stages',
        'find_cross_subpackage_references',
        'get_strategy_decisions',
      ])
      expect(tools.tools.every(tool => tool.annotations?.readOnlyHint)).toBe(true)

      const resources = await client.listResources()
      expect(resources.resources.map(resource => resource.uri)).toContain(`optimizer://reports/${path.basename(projectRoot)}/summary`)
    } finally {
      await close()
    }
  })

  it('resource_after_projectRootInput_readsTheFixedCacheReport', async () => {
    const { projectRoot, cacheDir } = createReportFixture()
    const { client, close } = await connectMcp(projectRoot)

    try {
      const result = await client.readResource({
        uri: `optimizer://reports/${path.basename(projectRoot)}/after`,
      })

      expect(result.contents[0].text).toBe(fs.readFileSync(path.join(cacheDir, 'dependency-graph.after.json'), 'utf8'))
    } finally {
      await close()
    }
  })
})
