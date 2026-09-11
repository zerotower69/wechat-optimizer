export interface InspectorMcpMigrationNotice {
  movedTo: string
  command: string
}

export const inspectorMcpMigration: InspectorMcpMigrationNotice = {
  movedTo: '@kaitow/wechat-optimizer-mcp',
  command: 'npx wechat-inspector-mcp --project-root <path>',
}

/** @deprecated The MCP runtime moved to `@kaitow/wechat-optimizer-mcp`. */
export function createInspectorMcpServer(_projectRoot: string): never {
  throw new Error(`The Inspector MCP server moved to ${inspectorMcpMigration.movedTo}. Run \`${inspectorMcpMigration.command}\` instead.`)
}

/** @deprecated The MCP runtime moved to `@kaitow/wechat-optimizer-mcp`. */
export function startInspectorMcpServer(projectRoot: string): never {
  throw new Error(`The Inspector MCP server moved to ${inspectorMcpMigration.movedTo}. Run \`${inspectorMcpMigration.command.replace('<path>', projectRoot)}\` instead.`)
}
