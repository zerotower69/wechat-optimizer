import type { DiagnosticInput, DiagnosticKind, EditorSpawn, ReportStage, VisualizationNode, VisualizationStage } from '@kaitow/wechat-optimizer-core'
import fs from 'node:fs'
import path from 'node:path'
import {
  createDiagnostics,
  createLayeredGraphQueryService,
  createPackageSizeComparison,
  createVisualizationStage,
  describeProjectPackage,
  EditorOpenError,
  filterDiagnostics,
  findCrossSubpackageReferences,
  loadInspectorConfig,
  loadOptimizerReports,
  normalizeStrategyDecision,
  openInEditor,
  readProjectManifest,
  readSourceFile,
  resolveSourceLocation,
  sanitizeConfigValue,
  SourceAccessError,
} from '@kaitow/wechat-optimizer-core'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { getOptimizerPolicy, getOptimizerRevision } from './index'
import { registerOptimizerPrompts } from './prompts'
import { registerOptimizerResources } from './resources'

export interface OptimizerMcpServerOptions {
  source?: { allowRead?: readonly string[], allowOpen?: boolean, maxFileSize?: number }
  spawn?: EditorSpawn
  mcp?: { allowMutations?: boolean, allowGitMutations?: boolean }
}

const stageSchema = z.enum(['before', 'plan', 'after'])

const READ_ONLY_ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, openWorldHint: false }

function textResult(value: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }],
  }
}

function errorResult(message: string) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify({ error: message }, null, 2) }],
    isError: true,
  }
}

function getStage(reports: ReturnType<typeof loadOptimizerReports>, stage: ReportStage): VisualizationStage | undefined {
  if (!reports[stage])
    return undefined
  const queried = createLayeredGraphQueryService(reports).query({ stage })
  return createVisualizationStage({ nodes: [...queried.nodes], links: [...queried.relations], diagnostics: [...queried.diagnostics] }, stage)
}

function emptyStage(stage: ReportStage): VisualizationStage {
  return { stage, nodes: [], links: [], diagnostics: [], summary: { nodes: 0, links: 0, packages: 0, subpackages: 0, duplicatePackages: 0 } }
}

function filterStageNodes(stage: VisualizationStage, filters: { moduleId?: string, packageName?: string, subpackage?: string, scope?: string }): VisualizationNode[] {
  return stage.nodes.filter((node) => {
    if (filters.moduleId && node.id !== filters.moduleId)
      return false
    if (filters.packageName && node.packageName !== filters.packageName)
      return false
    if (filters.subpackage && node.subpackage !== filters.subpackage)
      return false
    if (filters.scope && node.scope !== filters.scope)
      return false
    return true
  })
}

function mapSourceLocations(root: string, nodes: readonly VisualizationNode[], allowRead?: readonly string[]) {
  return nodes.map((node) => {
    const resolved = resolveSourceLocation({ root, nodeId: node.id, allowRead })
    return { ...node, source: resolved.resolved ? resolved.location : undefined, sourceUnresolvedReason: resolved.resolved ? undefined : resolved.reason }
  })
}

function createCurrentOptimizationContext(root: string, options: OptimizerMcpServerOptions) {
  const reports = loadOptimizerReports(root)
  const currentStage = getStage(reports, 'after') ?? getStage(reports, 'plan') ?? getStage(reports, 'before') ?? emptyStage('after')
  const config = loadInspectorConfig({ root })
  const decisions = reports.decisions.map(normalizeStrategyDecision).filter((decision): decision is NonNullable<typeof decision> => Boolean(decision))
  const crossSubpackageReferences = findCrossSubpackageReferences(reports)
  const diagnostics = createDiagnostics(collectDiagnosticInputs(root))
  const current = path.join(root, 'node_modules/.cache/zero-wechat-optimizer/current.json')
  const fresh = fs.existsSync(current) && Boolean(reports.before && reports.after && reports.wechatBefore && reports.wechatAfter)
  return {
    revision: getOptimizerRevision({ root }),
    reportStatus: fresh ? 'fresh' : fs.existsSync(current) ? 'stale' : 'missing',
    manifest: readProjectManifest(root),
    config: {
      source: config.source,
      diagnostics: config.diagnostics,
      value: sanitizeConfigValue(config.config),
    },
    graph: {
      stage: currentStage.stage,
      summary: currentStage.summary,
      nodes: mapSourceLocations(root, currentStage.nodes, options.source?.allowRead),
      links: currentStage.links,
    },
    sizeComparison: createPackageSizeComparison(reports) ?? null,
    crossSubpackageReferences,
    decisions,
    diagnostics,
  }
}

export function createOptimizerMcpServer(projectRoot: string, options: OptimizerMcpServerOptions = {}) {
  const root = path.resolve(projectRoot)
  const server = new McpServer({
    name: '@kaitow/wechat-optimizer-mcp',
    version: '1.0.0',
  }, {
    capabilities: { tools: {}, resources: {}, prompts: {} },
    instructions: 'Inspect WeChat mini-program optimization projects through current reports, configuration, dependency graphs, package-size evidence, strategy decisions, diagnostics, and allow-listed source mapping. Read-only tools never run builds or write source files; mutation tools require explicit confirmation and policy enablement.',
  })

  const loadReports = () => loadOptimizerReports(root)
  const revision = () => getOptimizerRevision({ root })
  const reportGate = () => {
    const current = path.join(root, 'node_modules/.cache/zero-wechat-optimizer/current.json')
    const reports = loadReports()
    const fresh = fs.existsSync(current) && Boolean(reports.before && reports.after && reports.wechatBefore && reports.wechatAfter)
    return { status: fresh ? 'fresh' : fs.existsSync(current) ? 'stale' : 'missing', revision: revision() } as const
  }

  server.registerTool('inspect_dependency_graph', {
    title: 'Inspect dependency graph',
    description: 'Read a normalized dependency graph stage with optional module, package, subpackage, scope, and link-type filters plus optional source mapping.',
    inputSchema: {
      stage: stageSchema.optional().default('after'),
      moduleId: z.string().optional(),
      packageName: z.string().optional(),
      subpackage: z.string().optional(),
      scope: z.string().optional(),
      linkType: z.string().optional(),
      includeSourceMapping: z.boolean().optional(),
      maxNodes: z.number().optional(),
      maxRelations: z.number().optional(),
      continuationToken: z.string().optional(),
    },
    annotations: READ_ONLY_ANNOTATIONS,
  }, ({ stage, moduleId, packageName, subpackage, scope, linkType, includeSourceMapping, maxNodes, maxRelations, continuationToken }) => {
    const reports = loadReports()
    const canonical = createLayeredGraphQueryService(reports).query({ stage, maxNodes, maxRelations, continuationToken })
    const normalized = reports[stage] ? createVisualizationStage({ nodes: [...canonical.nodes], links: [...canonical.relations], diagnostics: [...canonical.diagnostics] }, stage) : emptyStage(stage)
    const hasFilter = Boolean(moduleId || packageName || subpackage || scope)
    const nodes = hasFilter ? filterStageNodes(normalized, { moduleId, packageName, subpackage, scope }) : normalized.nodes
    const nodeIds = new Set(nodes.map(node => node.id))
    const links = normalized.links.filter((link) => {
      if (linkType && link.type !== linkType)
        return false
      return hasFilter ? nodeIds.has(link.source) && nodeIds.has(link.target) : true
    })
    const payloadNodes = includeSourceMapping ? mapSourceLocations(root, nodes, options.source?.allowRead) : nodes
    const boundedNodes = payloadNodes.slice(0, canonical.nodes.length)
    const boundedLinks = links.slice(0, canonical.relations.length)
    return textResult({
      stage,
      graphRef: canonical.graphRef,
      fingerprint: canonical.fingerprint,
      summary: normalized.summary,
      nodes: boundedNodes,
      links: boundedLinks,
      totalNodes: payloadNodes.length,
      totalRelations: links.length,
      truncated: canonical.truncated,
      continuationToken: canonical.continuationToken,
      diagnostics: canonical.diagnostics,
    })
  })

  server.registerTool('compare_optimization_stages', {
    title: 'Compare optimization stages',
    description: 'Compare node, edge, package, subpackage, and diagnostic counts between two report stages, with source-mapping counts and optional WeChat size comparison.',
    inputSchema: {
      from: stageSchema.default('before'),
      to: stageSchema.default('after'),
      includeSizeComparison: z.boolean().optional(),
    },
    annotations: READ_ONLY_ANNOTATIONS,
  }, ({ from, to, includeSizeComparison }) => {
    const reports = loadReports()
    const fromStage = getStage(reports, from) ?? emptyStage(from)
    const toStage = getStage(reports, to) ?? emptyStage(to)
    const sourceMapping = {
      from: mapSourceLocations(root, fromStage.nodes, options.source?.allowRead).filter(node => node.source).length,
      to: mapSourceLocations(root, toStage.nodes, options.source?.allowRead).filter(node => node.source).length,
    }
    const result: Record<string, unknown> = {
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
      sourceMapping,
    }
    if (includeSizeComparison !== false) {
      const sizeComparison = createPackageSizeComparison(reports) ?? null
      result.sizeComparison = sizeComparison
      result.measurement = sizeComparison?.measurement ?? 'unknown'
      result.claim = sizeComparison?.measurement === 'official' ? 'measured' : 'static-estimate-only'
    }
    return textResult(result)
  })

  server.registerTool('find_cross_subpackage_references', {
    title: 'Find cross-subpackage references',
    description: 'List static references that cross the main package or subpackage boundary, optionally filtered by subpackage and annotated with source locations.',
    inputSchema: {
      subpackage: z.string().optional(),
      includeSourceLocations: z.boolean().optional(),
    },
    annotations: READ_ONLY_ANNOTATIONS,
  }, ({ subpackage, includeSourceLocations }) => {
    let references = findCrossSubpackageReferences(loadReports())
    if (subpackage) {
      references = references.filter(reference => reference.sourceSubpackage === subpackage || reference.targetSubpackage === subpackage)
    }
    if (!includeSourceLocations)
      return textResult(references)
    return textResult(references.map((reference) => {
      const resolved = resolveSourceLocation({ root, nodeId: reference.source, allowRead: options.source?.allowRead })
      return { ...reference, sourceLocation: resolved.resolved ? resolved.location : undefined }
    }))
  })

  server.registerTool('get_strategy_decisions', {
    title: 'Get strategy decisions',
    description: 'Read normalized node_modules strategy decisions with derived status (applied/conflict/retained/skipped) and subpackage placement, optionally filtered.',
    inputSchema: {
      packageName: z.string().optional(),
      strategyName: z.string().optional(),
      status: z.enum(['applied', 'conflict', 'retained', 'skipped']).optional(),
      subpackage: z.string().optional(),
    },
    annotations: READ_ONLY_ANNOTATIONS,
  }, ({ packageName, strategyName, status, subpackage }) => {
    const decisions = loadReports().decisions.map(normalizeStrategyDecision).filter((decision): decision is NonNullable<typeof decision> => Boolean(decision)).filter((decision) => {
      if (packageName && decision.packageName !== packageName)
        return false
      if (strategyName && decision.strategyName !== strategyName)
        return false
      if (status && decision.status !== status)
        return false
      if (subpackage && decision.subpackage !== subpackage)
        return false
      return true
    })
    return textResult(decisions)
  })

  server.registerTool('inspect_project_manifest', {
    title: 'Inspect project manifest',
    description: 'Read sanitized project metadata: main package, subpackages, package manager, report stages, and field-level warnings. Paths are relative to the project root.',
    inputSchema: {},
    annotations: READ_ONLY_ANNOTATIONS,
  }, () => textResult(readProjectManifest(root)))

  server.registerTool('inspect_package_manifest', {
    title: 'Inspect package manifest',
    description: 'Read a single package.json by relative path or package name, including module and relation counts from the latest report stage.',
    inputSchema: {
      path: z.string().optional(),
      packageName: z.string().optional(),
    },
    annotations: READ_ONLY_ANNOTATIONS,
  }, ({ path: packagePath, packageName }) => textResult(describeProjectPackage(root, { path: packagePath, packageName })))

  server.registerTool('inspect_optimizer_config', {
    title: 'Inspect optimizer config',
    description: 'Read the effective inspector/optimizer configuration snapshot with its source file, config diagnostics, and redacted sensitive values.',
    inputSchema: {},
    annotations: READ_ONLY_ANNOTATIONS,
  }, () => {
    const config = loadInspectorConfig({ root })
    return textResult({ source: config.source, diagnostics: config.diagnostics, config: sanitizeConfigValue(config.config) })
  })

  server.registerTool('inspect_current_optimization_context', {
    title: 'Inspect current optimization context',
    description: 'Read the complete current optimization context in one call: project manifest, effective config, latest dependency graph, package-size comparison, cross-subpackage references, strategy decisions, diagnostics, revision, and report freshness.',
    inputSchema: {},
    annotations: READ_ONLY_ANNOTATIONS,
  }, () => textResult(createCurrentOptimizationContext(root, options)))

  server.registerTool('get_packaging_optimization_guidance', {
    title: 'Get packaging optimization guidance',
    description: 'Explain how to update Inspector configuration and verify optimized WeChat packaging using the current project evidence. Returns a safe, review-first workflow and the relevant supported config sections.',
    inputSchema: {
      goal: z.string().optional(),
    },
    annotations: READ_ONLY_ANNOTATIONS,
  }, ({ goal }) => {
    const context = createCurrentOptimizationContext(root, options)
    const recommendations: string[] = []
    if (context.crossSubpackageReferences.length)
      recommendations.push('Review cross-subpackage references before moving dependencies; shared imports may force duplication or main-package retention.')
    if (context.graph.summary.duplicatePackages)
      recommendations.push('Prioritize duplicated node_modules packages and verify each placement decision against package boundaries.')
    if (context.diagnostics.some(item => item.level === 'error'))
      recommendations.push('Resolve error-level diagnostics before changing package placement rules.')
    if (!context.sizeComparison)
      recommendations.push('Run the integrated baseline and optimized builds before claiming package-size improvement.')
    return textResult({
      goal: goal || 'Reduce the main package and avoid incompatible cross-subpackage placement.',
      configTarget: context.config.source ?? 'inspector.config.ts',
      supportedConfigSections: {
        optimizer: {
          mainPackage: ['modules', 'dependencies'],
          dependencies: ['strategy', 'exclude', 'shared'],
          experimental: ['copyToSubpackages'],
          chunkPriority: ['optimizer', 'user'],
        },
        analysis: ['adapter', 'customAdapter', 'build.baseline', 'build.optimized', 'build.budgets'],
        mcp: ['allowMutations', 'allowGitMutations'],
      },
      workflow: [
        'Call inspect_current_optimization_context and cite concrete nodes, links, packages, decisions, and diagnostics.',
        'Propose the smallest inspector.config change; do not rewrite detected build commands without evidence.',
        'Preview configuration changes and explain package-placement risks before requesting confirmation.',
        'Run the integrated baseline and optimized build through the Bridge only after explicit confirmation.',
        'Compare official package measurements when available; label static estimates as estimates.',
        'Re-read the current context and verify revision, diagnostics, cross-package references, and budgets.',
      ],
      recommendations,
      evidence: context,
    })
  })

  server.registerTool('inspect_diagnostics', {
    title: 'Inspect diagnostics',
    description: 'Read unified diagnostics from configuration, project metadata, and report stages, optionally filtered by level or kind.',
    inputSchema: {
      level: z.enum(['info', 'warning', 'error']).optional(),
      kind: z.string().optional(),
    },
    annotations: READ_ONLY_ANNOTATIONS,
  }, ({ level, kind }) => {
    const diagnostics = createDiagnostics(collectDiagnosticInputs(root))
    return textResult(filterDiagnostics(diagnostics, {
      levels: level ? [level] : undefined,
      kinds: kind ? [kind as DiagnosticKind] : undefined,
    }))
  })

  server.registerTool('resolve_source_location', {
    title: 'Resolve source location',
    description: 'Map a graph node to its original source file, returning a relative path, package info, and an explanatory reason when the node cannot be mapped.',
    inputSchema: {
      nodeId: z.string(),
    },
    annotations: READ_ONLY_ANNOTATIONS,
  }, ({ nodeId }) => textResult(resolveSourceLocation({ root, nodeId, allowRead: options.source?.allowRead })))

  server.registerTool('read_source_file', {
    title: 'Read source file',
    description: 'Read allow-listed source content by relative path or node id, with optional line ranges. Fails with a structured error outside the allow-list.',
    inputSchema: {
      path: z.string().optional(),
      nodeId: z.string().optional(),
      startLine: z.number().int().positive().optional(),
      endLine: z.number().int().positive().optional(),
    },
    annotations: READ_ONLY_ANNOTATIONS,
  }, ({ path: filePath, nodeId, startLine, endLine }) => {
    try {
      let target = filePath
      if (!target && nodeId) {
        const resolved = resolveSourceLocation({ root, nodeId, allowRead: options.source?.allowRead })
        if (!resolved.resolved)
          return errorResult(`Unable to resolve source location: ${resolved.reason}`)
        target = resolved.location.path
      }
      if (!target)
        return errorResult('Provide either path or nodeId to read a source file.')
      return textResult(readSourceFile({ root, path: target, startLine, endLine, allowRead: options.source?.allowRead, maxFileSize: options.source?.maxFileSize }))
    }
    catch (error) {
      return errorResult(error instanceof Error ? error.message : String(error))
    }
  })

  server.registerTool('open_source_file', {
    title: 'Open source file',
    description: 'Open an allow-listed source file in the local editor (VS Code preferred, system editor fallback). Side effect on the host machine; controlled by source.allowOpen.',
    inputSchema: {
      path: z.string().optional(),
      nodeId: z.string().optional(),
      line: z.number().int().positive().optional(),
      column: z.number().int().positive().optional(),
      mode: z.enum(['preferred', 'vscode', 'system']).optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, async ({ path: filePath, nodeId, line, column, mode }) => {
    if (options.source?.allowOpen === false) {
      return errorResult('Opening files in the local editor is disabled by source.allowOpen.')
    }
    try {
      let target = filePath
      let resolvedLine = line
      if (!target && nodeId) {
        const resolved = resolveSourceLocation({ root, nodeId, allowRead: options.source?.allowRead })
        if (!resolved.resolved)
          return errorResult(`Unable to resolve source location: ${resolved.reason}`)
        target = resolved.location.path
        resolvedLine = resolvedLine ?? resolved.location.line
      }
      if (!target)
        return errorResult('Provide either path or nodeId to open a source file.')
      const result = await openInEditor({ root, path: target, line: resolvedLine, column, mode: mode ?? 'preferred', allowRead: options.source?.allowRead, spawn: options.spawn })
      return textResult(result)
    }
    catch (error) {
      const message = error instanceof SourceAccessError || error instanceof EditorOpenError ? error.message : error instanceof Error ? error.message : String(error)
      return errorResult(message)
    }
  })

  const policy = getOptimizerPolicy({ root }, options.mcp)
  if (policy.allowMutations) {
    const mutationAnnotations = { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
    for (const [name, title] of [
      ['generate_optimizer_config', 'Generate optimizer config'],
      ['patch_optimizer_config', 'Patch optimizer config'],
      ['run_analysis', 'Run analysis'],
      ['cancel_analysis', 'Cancel analysis'],
    ] as const) {
      server.registerTool(name, {
        title,
        description: `${title}; requires explicit user confirmation and a fresh revision check.`,
        inputSchema: { confirmation: z.literal(true), revision: z.string().optional() },
        annotations: mutationAnnotations,
      }, ({ confirmation, revision: expectedRevision }) => {
        if (!confirmation)
          return errorResult('Mutation requires explicit confirmation.')
        const gate = reportGate()
        if (expectedRevision && expectedRevision !== gate.revision)
          return errorResult('Project revision changed; refresh the preview.')
        if (name === 'run_analysis' || name === 'cancel_analysis')
          return errorResult(`${name} requires the current Bridge analysis manager; no local execution is performed by MCP.`)
        return textResult({ preview: true, mutation: name, revision: gate.revision, reportStatus: gate.status, confirmationRequired: true })
      })
    }
    if (policy.allowGitMutations) {
      server.registerTool('commit_decision_preview', {
        title: 'Commit decision preview',
        description: 'Commit only the config files included in a fresh, confirmed decision preview.',
        inputSchema: { confirmation: z.literal(true), token: z.string(), revision: z.string() },
        annotations: mutationAnnotations,
      }, ({ confirmation, token, revision: expectedRevision }) => {
        if (!confirmation)
          return errorResult('Git mutation requires explicit confirmation.')
        const gate = reportGate()
        if (gate.status !== 'fresh' || gate.revision !== expectedRevision || !token)
          return errorResult('Commit requires a matching fresh report, revision, and preview token.')
        return textResult({ previewTokenAccepted: true, revision: gate.revision, destructive: true, delegatedToBridge: true })
      })
    }
  }

  registerOptimizerResources(server, root)
  registerOptimizerPrompts(server)

  return server
}

function collectDiagnosticInputs(root: string): DiagnosticInput[] {
  const inputs: DiagnosticInput[] = []
  const config = loadInspectorConfig({ root })
  for (const diagnostic of config.diagnostics) {
    inputs.push({ kind: 'configuration', level: 'warning', message: diagnostic.message, context: { code: diagnostic.code, source: config.source } })
  }
  const manifest = readProjectManifest(root)
  for (const diagnostic of manifest.diagnostics) {
    inputs.push({ kind: 'project-metadata', level: 'warning', message: diagnostic.message, context: { field: diagnostic.field, path: diagnostic.path } })
  }
  const reports = loadOptimizerReports(root)
  for (const stage of ['before', 'plan', 'after'] as const) {
    const report = reports[stage]
    if (!report)
      continue
    for (const item of report.diagnostics ?? []) {
      if (!item || typeof item !== 'object')
        continue
      const record = item as Record<string, unknown>
      inputs.push({
        kind: typeof record.kind === 'string' ? record.kind : 'report',
        level: record.level === 'warning' || record.level === 'error' ? record.level : undefined,
        moduleId: typeof record.moduleId === 'string' ? record.moduleId : undefined,
        message: typeof record.message === 'string' ? record.message : undefined,
        context: { ...record, stage },
      })
    }
  }
  return inputs
}
