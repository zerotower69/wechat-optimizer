import type { VisualizationServer } from './server'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { startVisualizationServer } from './server'

const temporaryDirectories: string[] = []
const servers: VisualizationServer[] = []

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close()))
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

describe('startVisualizationServer', () => {
  it('serves the generated visualization and rejects unknown paths', async () => {
    const reportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-optimizer-server-'))
    temporaryDirectories.push(reportDir)
    fs.writeFileSync(path.join(reportDir, 'static-dependency-graph.raw.json'), JSON.stringify({
      stage: 'raw',
      nodes: [{ id: 'main.js', scope: 'main' }],
      links: [],
    }))

    const server = await startVisualizationServer({ reportDir, port: 0 })
    servers.push(server)

    const homeResponse = await fetch(server.url)
    expect(homeResponse.status).toBe(200)
    expect(await homeResponse.text()).toContain('uni-app Bundle Optimizer Inspector')

    const missingResponse = await fetch(`${server.url}missing`)
    expect(missingResponse.status).toBe(404)
  })
})
