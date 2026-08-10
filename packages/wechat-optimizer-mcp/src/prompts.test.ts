import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { expect, it } from 'vitest'
import { createOptimizerMcpServer } from './server'

it('exposes four confirmation-first prompts', async () => {
  const server = createOptimizerMcpServer(process.cwd())
  const client = new Client({ name: 'prompt-test', version: '1.0.0' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])
  try {
    const prompts = await client.listPrompts()
    expect(prompts.prompts.map(prompt => prompt.name)).toEqual(expect.arrayContaining([
      'inspect_project',
      'repair_optimizer_config',
      'optimize_to_budget',
      'review_decision_history',
    ]))
    expect(prompts.prompts.length).toBeGreaterThanOrEqual(4)
  }
  finally {
    await client.close()
    await server.close()
  }
})
