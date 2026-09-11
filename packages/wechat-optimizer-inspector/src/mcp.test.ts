import { expect, it } from 'vitest'
import { createInspectorMcpServer, inspectorMcpMigration, startInspectorMcpServer } from './mcp'

it('points MCP consumers to the standalone MCP package', () => {
  expect(inspectorMcpMigration.movedTo).toBe('@kaitow/wechat-optimizer-mcp')
  expect(() => createInspectorMcpServer('/tmp/project')).toThrowError(/@kaitow\/wechat-optimizer-mcp/)
  expect(() => startInspectorMcpServer('/tmp/project')).toThrowError(/wechat-inspector-mcp --project-root \/tmp\/project/)
})
