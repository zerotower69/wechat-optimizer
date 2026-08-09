import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

export function registerOptimizerPrompts(server: McpServer) {
  server.registerPrompt('diagnose_subpackage_optimization', {
    title: 'Diagnose subpackage optimization',
    description: 'Guide an assistant through a read-only diagnosis of subpackage optimization using the fixed tool order.',
    argsSchema: {
      focus: z.string().optional(),
    },
  }, ({ focus }) => ({
    description: 'Analyze the optimizer project without triggering a build.',
    messages: [{
      role: 'user',
      content: {
        type: 'text',
        text: [
          'Diagnose the uni-app subpackage optimization for this project using only the read-only optimizer MCP tools.',
          'Follow this order and cite concrete module ids, package names, and decision ids:',
          '1. inspect_project_manifest',
          '2. inspect_optimizer_config',
          '3. inspect_dependency_graph (before, plan, after as available)',
          '4. compare_optimization_stages',
          '5. find_cross_subpackage_references',
          '6. get_strategy_decisions',
          '7. inspect_diagnostics',
          '8. resolve_source_location (only for modules central to the findings)',
          '9. read_source_file (only when a mapped source location must be verified)',
          `Focus: ${focus || 'cross-subpackage references, duplicate node_modules packages, strategy conflicts, and unresolved source mappings'}.`,
          'Do not run builds, do not modify configuration, and do not edit source files.',
        ].join('\n'),
      },
    }],
  }))
}
