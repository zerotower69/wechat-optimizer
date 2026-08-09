import fs from 'node:fs'
import path from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import {
  createVisualizationModel,
  loadOptimizerReports,
  type OptimizerReportStage,
} from './report'

const stageSchema = z.enum(['before', 'plan', 'after'])

function textResult(value: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }],
  }
}

function getStage(model: ReturnType<typeof createVisualizationModel>, stage: OptimizerReportStage) {
  return model.stages[stage] ?? {
    stage,
    nodes: [],
    links: [],
    diagnostics: [],
    summary: { nodes: 0, links: 0, packages: 0, subpackages: 0, duplicatePackages: 0 },
  }
}

export function createInspectorMcpServer(projectRoot: string) {
  const resolvedProjectRoot = path.resolve(projectRoot)
  const server = new McpServer({
    name: '@zero/uniapp-optimizer-inspector',
    version: '1.0.0',
  }, {
    capabilities: { tools: {}, resources: {}, prompts: {} },
    instructions: 'Read-only inspection of uni-app bundle optimizer reports. This server never runs builds or writes source files.',
  })

  const loadReports = () => loadOptimizerReports(resolvedProjectRoot)
  const loadModel = () => createVisualizationModel(loadReports())
  const reportCacheDir = () => loadReports().reportDir

  server.registerTool('inspect_dependency_graph', {
    title: 'Inspect dependency graph',
    description: 'Read a dependency graph stage, optionally filtered to one module.',
    inputSchema: {
      stage: stageSchema.optional().default('after'),
      moduleId: z.string().optional(),
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  }, ({ stage, moduleId }) => {
    const graph = getStage(loadModel(), stage)
    if (!moduleId) return textResult(graph)
    const nodes = graph.nodes.filter(node => node.id === moduleId)
    const links = graph.links.filter(link => link.source === moduleId || link.target === moduleId)
    return textResult({ stage, moduleId, nodes, links })
  })

  server.registerTool('compare_optimization_stages', {
    title: 'Compare optimization stages',
    description: 'Compare node, edge, package, subpackage, and diagnostic counts between two report stages.',
    inputSchema: {
      from: stageSchema.default('before'),
      to: stageSchema.default('after'),
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  }, ({ from, to }) => {
    const model = loadModel()
    const fromStage = getStage(model, from)
    const toStage = getStage(model, to)
    return textResult({
      from,
      to,
      summary: {
        nodes: toStage.summary.nodes - fromStage.summary.nodes,
        links: toStage.summary.links - fromStage.summary.links,
        packages: toStage.summary.packages - fromStage.summary.packages,
        subpackages: toStage.summary.subpackages - fromStage.summary.subpackages,
        duplicatePackages: toStage.summary.duplicatePackages - fromStage.summary.duplicatePackages,
        diagnostics: toStage.diagnostics.length - fromStage.diagnostics.length,
      },
    })
  })

  server.registerTool('find_cross_subpackage_references', {
    title: 'Find cross-subpackage references',
    description: 'List static references that cross the main package or subpackage boundary.',
    inputSchema: {},
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  }, () => textResult(loadModel().crossSubpackageReferences))

  server.registerTool('get_strategy_decisions', {
    title: 'Get strategy decisions',
    description: 'Read node_modules strategy decisions, optionally filtered by package or strategy.',
    inputSchema: {
      packageName: z.string().optional(),
      strategyName: z.string().optional(),
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  }, ({ packageName, strategyName }) => {
    const decisions = loadModel().decisions.filter((decision) => {
      if (!decision || typeof decision !== 'object') return false
      const value = decision as Record<string, unknown>
      return (!packageName || value.packageName === packageName)
        && (!strategyName || value.strategyName === strategyName)
    })
    return textResult(decisions)
  })

  const buildId = path.basename(resolvedProjectRoot)
  const resourceDefinitions = [
    ['before', 'Dependency graph before optimization', 'dependency-graph.before.json'],
    ['plan', 'Dependency graph after strategy planning', 'dependency-graph.plan.json'],
    ['after', 'Dependency graph from final artifacts', 'dependency-graph.after.json'],
  ]
  for (const [stage, title, filename] of resourceDefinitions) {
    server.registerResource(stage, `optimizer://reports/${buildId}/${stage}`, {
      title,
      description: `Read-only ${stage} optimizer report`,
      mimeType: 'application/json',
    }, () => {
      const filePath = path.join(reportCacheDir(), filename)
      return {
        contents: [{ uri: `optimizer://reports/${buildId}/${stage}`, mimeType: 'application/json', text: requireReportFile(filePath) }],
      }
    })
  }

  server.registerResource('summary', `optimizer://reports/${buildId}/summary`, {
    title: 'Optimizer report summary',
    description: 'Read-only summary of all available optimizer reports',
    mimeType: 'application/json',
  }, () => ({
    contents: [{
      uri: `optimizer://reports/${buildId}/summary`,
      mimeType: 'application/json',
      text: JSON.stringify(loadModel(), null, 2),
    }],
  }))

  server.registerPrompt('diagnose_subpackage_optimization', {
    title: 'Diagnose subpackage optimization',
    description: 'Guide an assistant through read-only diagnosis of graph changes and cross-subpackage references.',
    argsSchema: {
      focus: z.string().optional(),
    },
  }, ({ focus }) => ({
    description: 'Analyze the provided optimizer report without triggering a build.',
    messages: [{
      role: 'user',
      content: {
        type: 'text',
        text: `Inspect the before, plan, and after dependency graph reports. Focus: ${focus || 'cross-subpackage references, duplicate node_modules packages, and strategy fallbacks'}. Use the read-only inspection tools and cite concrete module IDs.`,
      },
    }],
  }))

  return server
}

function requireReportFile(filePath: string) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Report file not found: ${filePath}`)
  }
  return fs.readFileSync(filePath, 'utf8')
}

export async function startInspectorMcpServer(projectRoot: string) {
  const server = createInspectorMcpServer(projectRoot)
  await server.connect(new StdioServerTransport())
}
