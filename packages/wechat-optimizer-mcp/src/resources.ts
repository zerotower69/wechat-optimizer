import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {
  createDiagnostics,
  createPackageSizeComparison,
  createVisualizationStage,
  describeProjectPackage,
  findCrossSubpackageReferences,
  loadInspectorConfig,
  loadOptimizerReports,
  normalizeStrategyDecision,
  readProjectManifest,
  sanitizeConfigValue,
  summarizeOptimizerReports,
} from '@kaitow/wechat-optimizer-core'
import { ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js'

function jsonContents(uri: string, value: unknown) {
  return {
    contents: [{
      uri,
      mimeType: 'application/json',
      text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
    }],
  }
}

export function registerOptimizerResources(server: McpServer, projectRoot: string) {
  const root = path.resolve(projectRoot)
  const buildId = path.basename(root)
  const loadReports = () => loadOptimizerReports(root)
  const revision = () => {
    const current = path.join(root, 'node_modules/.cache/zero-wechat-optimizer/current.json')
    return fs.existsSync(current) ? createHash('sha256').update(fs.readFileSync(current)).digest('hex') : 'unpublished'
  }

  const stageResources = [
    ['before', 'Dependency graph before optimization'],
    ['plan', 'Dependency graph after strategy planning'],
    ['after', 'Dependency graph from final artifacts'],
  ] as const
  for (const [stage, title] of stageResources) {
    const uri = `optimizer://reports/${buildId}/${stage}`
    server.registerResource(stage, uri, {
      title,
      description: `Read-only ${stage} optimizer report`,
      mimeType: 'application/json',
    }, () => jsonContents(uri, { revision: revision(), ...(loadReports()[stage] ?? { error: 'report-stage-not-found' }) }))
  }

  const summaryUri = `optimizer://reports/${buildId}/summary`
  server.registerResource('summary', summaryUri, {
    title: 'Optimizer report summary',
    description: 'Read-only summary of all available optimizer reports',
    mimeType: 'application/json',
  }, () => {
    const reports = loadReports()
    return jsonContents(summaryUri, { revision: revision(), summary: summarizeOptimizerReports(reports), sizeComparison: createPackageSizeComparison(reports) ?? null, decisions: reports.decisions.length })
  })

  const manifestUri = `optimizer://project/${buildId}/manifest`
  server.registerResource('project-manifest', manifestUri, {
    title: 'Project manifest',
    description: 'Read-only sanitized project metadata with relative paths',
    mimeType: 'application/json',
  }, () => jsonContents(manifestUri, readProjectManifest(root)))

  const configUri = `optimizer://project/${buildId}/config`
  server.registerResource('project-config', configUri, {
    title: 'Optimizer configuration',
    description: 'Read-only effective Inspector/optimizer configuration snapshot with redacted sensitive values',
    mimeType: 'application/json',
  }, () => {
    const config = loadInspectorConfig({ root })
    return jsonContents(configUri, { source: config.source, diagnostics: config.diagnostics, config: sanitizeConfigValue(config.config) })
  })

  const diagnosticsUri = `optimizer://project/${buildId}/diagnostics`
  server.registerResource('project-diagnostics', diagnosticsUri, {
    title: 'Project diagnostics',
    description: 'Read-only unified diagnostics across configuration, metadata, and report stages',
    mimeType: 'application/json',
  }, () => {
    const reports = loadReports()
    const inputs = (['before', 'plan', 'after'] as const).flatMap((stage) => {
      const report = reports[stage]
      if (!report)
        return []
      return (report.diagnostics ?? []).flatMap((item) => {
        if (!item || typeof item !== 'object')
          return []
        const record = item as Record<string, unknown>
        return [{
          kind: typeof record.kind === 'string' ? record.kind : 'report',
          moduleId: typeof record.moduleId === 'string' ? record.moduleId : undefined,
          message: typeof record.message === 'string' ? record.message : undefined,
          context: { ...record, stage },
        }]
      })
    })
    return jsonContents(diagnosticsUri, createDiagnostics(inputs))
  })

  const currentContextUri = `optimizer://project/${buildId}/current-optimization-context`
  server.registerResource('current-optimization-context', currentContextUri, {
    title: 'Current optimization context',
    description: 'Complete current project evidence for AI analysis: effective config, latest dependency graph, package sizes, cross-package references, decisions, diagnostics, and revision.',
    mimeType: 'application/json',
  }, () => {
    const reports = loadReports()
    const currentReport = reports.after ?? reports.plan ?? reports.before
    const graph = currentReport
      ? createVisualizationStage(currentReport, reports.after ? 'after' : reports.plan ? 'plan' : 'before')
      : { stage: 'after', nodes: [], links: [], diagnostics: [], summary: { nodes: 0, links: 0, packages: 0, subpackages: 0, duplicatePackages: 0 } }
    const config = loadInspectorConfig({ root })
    return jsonContents(currentContextUri, {
      revision: revision(),
      manifest: readProjectManifest(root),
      config: { source: config.source, diagnostics: config.diagnostics, value: sanitizeConfigValue(config.config) },
      graph,
      sizeComparison: createPackageSizeComparison(reports) ?? null,
      crossSubpackageReferences: findCrossSubpackageReferences(reports),
      decisions: reports.decisions.map(normalizeStrategyDecision).filter(Boolean),
      guidance: {
        configTarget: config.source ?? 'inspector.config.ts',
        workflow: [
          'Inspect current graph and diagnostics before proposing package placement changes.',
          'Update the smallest supported Inspector config section and preview the diff.',
          'Run baseline and optimized builds only after explicit confirmation.',
          'Verify official package sizes, budgets, cross-package references, and revision after the build.',
        ],
      },
    })
  })

  server.registerResource('project-package', new ResourceTemplate(`optimizer://project/${buildId}/package/{packagePath}`, { list: undefined }), {
    title: 'Package manifest details',
    description: 'Read-only package.json details by URL-encoded relative package.json path',
    mimeType: 'application/json',
  }, (uri, variables) => {
    const encoded = typeof variables.packagePath === 'string' ? variables.packagePath : ''
    return jsonContents(uri.href, describeProjectPackage(root, { path: decodeURIComponent(encoded) }))
  })
}
