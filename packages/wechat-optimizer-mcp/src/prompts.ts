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
          'Diagnose the WeChat mini-program subpackage optimization for this project using only the read-only optimizer MCP tools.',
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
  const prompts = [
    ['inspect_project', 'Inspect project', 'Inspect project metadata, revision, reports, diagnostics, and explain evidence without mutation.'],
    ['repair_optimizer_config', 'Repair optimizer config', 'Propose configuration repairs. Explain each option, risk, conflicts, and verification; ask for confirmation before any mutation.'],
    ['optimize_to_budget', 'Optimize to budget', 'Compare budgets and propose decisions. Distinguish official measurement from static estimates; ask for confirmation before any mutation.'],
    ['review_decision_history', 'Review decision history', 'Review strategy decisions, conflicts, applied status, and validation gaps. Ask for confirmation before any mutation.'],
    ['update_config_and_optimize_packaging', 'Update config and optimize packaging', 'Use inspect_current_optimization_context and get_packaging_optimization_guidance to propose the smallest configuration update, explain package-placement effects, and define baseline/optimized verification. Ask for confirmation before any mutation or build.'],
  ] as const
  for (const [name, title, instruction] of prompts) {
    server.registerPrompt(name, { title, description: instruction, argsSchema: { focus: z.string().optional() } }, ({ focus }) => ({
      description: instruction,
      messages: [{ role: 'user', content: { type: 'text', text: `${instruction}\nUse only read-only tools first. State option effects, risks, conflicts, and verification steps. Never mutate without explicit user confirmation.${focus ? `\nFocus: ${focus}` : ''}` } }],
    }))
  }
}
