import type { AnalysisProject, ProjectAdapter, ResolvedProjectAdapter } from '@zero/wechat-optimizer-core'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { loadInspectorConfig, readProjectManifest, resolveProjectAdapter } from '@zero/wechat-optimizer-core'

const CONFIG_FILENAMES = ['inspector.config.ts', 'inspector.config.mts', 'inspector.config.mjs', 'inspector.config.js'] as const

export interface ProjectInspection {
  project: AnalysisProject
  packageManager?: AnalysisProject['packageManager']
  adapter?: ResolvedProjectAdapter['adapter']
  adapterSource?: ResolvedProjectAdapter['source']
  candidates: ResolvedProjectAdapter['candidates']
  detectionDiagnostics: readonly unknown[]
  plan?: ReturnType<NonNullable<ResolvedProjectAdapter['adapter']>['createPlan']>
  config: ReturnType<typeof loadInspectorConfig>
}

export function scanInspectorConfigs(root: string): string[] {
  return CONFIG_FILENAMES.filter(filename => fs.existsSync(path.join(root, filename))).sort()
}

export function inspectProject(options: { root: string, explicitAdapter?: ProjectAdapter, customAdapter?: ProjectAdapter }): ProjectInspection {
  const root = path.resolve(options.root)
  const configFiles = scanInspectorConfigs(root)
  if (configFiles.length > 1)
    throw new Error(`Multiple inspector config files found: ${configFiles.join(', ')}`)
  const manifest = readProjectManifest(root)
  const project: AnalysisProject = { root, manifest, packageManager: manifest.packageManager }
  const resolved = resolveProjectAdapter({ project, explicitAdapter: options.explicitAdapter, customAdapter: options.customAdapter })
  return {
    project,
    packageManager: manifest.packageManager,
    adapter: resolved.adapter,
    adapterSource: resolved.source,
    candidates: resolved.candidates,
    detectionDiagnostics: resolved.diagnostics,
    plan: resolved.adapter?.createPlan(project),
    config: loadInspectorConfig({ root }),
  }
}

export interface EnsureInspectorConfigResult {
  status: 200 | 201 | 409
  path: string
  source: string
}

export function ensureInspectorConfig(options: { root: string, beforeRename?: () => void }): EnsureInspectorConfigResult {
  const root = path.resolve(options.root)
  const existing = scanInspectorConfigs(root)
  if (existing.length)
    return { status: 200, path: path.join(root, existing[0]), source: existing[0] }

  fs.mkdirSync(root, { recursive: true })
  const target = path.join(root, 'inspector.config.js')
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`
  const file = fs.openSync(temporary, 'wx', 0o600)
  try {
    fs.writeFileSync(file, 'export default { optimizer: {}, analysis: {} }\n', 'utf8')
    fs.fsyncSync(file)
    fs.closeSync(file)
    options.beforeRename?.()
    if (scanInspectorConfigs(root).length)
      return { status: 409, path: target, source: 'conflict' }
    fs.renameSync(temporary, target)
    const directory = fs.openSync(root, 'r')
    try {
      fs.fsyncSync(directory)
    }
    finally {
      fs.closeSync(directory)
    }
    return { status: 201, path: target, source: 'generated' }
  }
  finally {
    try {
      fs.closeSync(file)
    }
    catch {}
    try {
      fs.unlinkSync(temporary)
    }
    catch {}
  }
}
