import type { BuildStage } from './adapter'
import type { ConfigValueOrigin } from './config'
import type { ReportStage } from './report'
import type { BuildSettings } from './schema'
import fs from 'node:fs'
import path from 'node:path'
import { getAvailableReportStages, loadOptimizerReports } from './report'

export type PackageManager = 'pnpm' | 'yarn' | 'npm' | 'bun'

export interface ProjectFieldDiagnostic {
  field: 'packageJson' | 'pagesJson' | 'subpackagePackageJson'
  level: 'warning'
  message: string
  path?: string
}

export interface PackageInfo {
  name?: string
  version?: string
  packageJson?: string
}

export interface SubpackageInfo extends PackageInfo {
  root: string
}

export interface ProjectManifest {
  project: Pick<PackageInfo, 'name' | 'version'>
  packages: {
    main: PackageInfo
    subpackages: SubpackageInfo[]
  }
  packageManager?: PackageManager
  reportStages: ReportStage[]
  diagnostics: ProjectFieldDiagnostic[]
}

export interface AnalysisProject {
  root: string
  manifest?: unknown
  packageManager?: PackageManager
}

export interface ResolvedProjectBuildSettings {
  adapter: { id: string, confidence?: number, reasons: readonly string[] }
  settings: BuildSettings
  sources: Readonly<Record<string, ConfigValueOrigin>>
}

export function resolveProjectBuildSettings(options: {
  root: string
  detected: { id: string, confidence?: number, reasons: readonly string[], stages: readonly BuildStage[] }
  config?: { build?: Partial<BuildSettings> }
}): ResolvedProjectBuildSettings {
  const [baseline, optimized] = options.detected.stages
  if (!baseline || !optimized)
    throw new TypeError('Detected project adapter must provide baseline and optimized build stages.')
  const config = options.config?.build
  const settings = {
    baseline: { ...baseline.command, outputDirectory: baseline.outputDirectory, ...config?.baseline },
    optimized: { ...optimized.command, outputDirectory: optimized.outputDirectory, ...config?.optimized },
    budgets: config?.budgets,
    mcp: { allowMutations: false, allowGitMutations: false },
  } as BuildSettings
  const sources: Record<string, ConfigValueOrigin> = { adapter: { source: 'detected' } }
  for (const stage of ['baseline', 'optimized'] as const) {
    for (const field of ['executable', 'args', 'shell', 'outputDirectory', 'cwd', 'environment'] as const)
      sources[`${stage}.${field}`] = { source: config?.[stage] && field in config[stage] ? 'config' : 'detected' }
  }
  return { adapter: { id: options.detected.id, confidence: options.detected.confidence, reasons: options.detected.reasons }, settings, sources }
}

interface PagesConfig {
  subPackages?: Array<{ root?: unknown }>
  subpackages?: Array<{ root?: unknown }>
}

export function readProjectManifest(root: string): ProjectManifest {
  const projectRoot = path.resolve(root)
  const diagnostics: ProjectFieldDiagnostic[] = []
  const main = readPackageInfo(projectRoot, 'package.json', 'packageJson', diagnostics)
  const pages = readPagesConfig(projectRoot, diagnostics)
  const subpackages = getSubpackageRoots(pages).map((subpackageRoot) => {
    const packageJson = toRelativePath(path.join(subpackageRoot, 'package.json'))
    const packageInfo = readPackageInfo(projectRoot, packageJson, 'subpackagePackageJson', diagnostics, false)
    return {
      root: subpackageRoot,
      ...packageInfo,
    }
  })

  return {
    project: { name: main.name, version: main.version },
    packages: { main, subpackages },
    packageManager: detectPackageManager(projectRoot),
    reportStages: getAvailableReportStages(projectRoot),
    diagnostics,
  }
}

export function detectPackageManager(projectRoot: string): PackageManager | undefined {
  const lockfiles: Array<[PackageManager, string]> = [
    ['pnpm', 'pnpm-lock.yaml'],
    ['yarn', 'yarn.lock'],
    ['bun', 'bun.lockb'],
    ['bun', 'bun.lock'],
    ['npm', 'package-lock.json'],
  ]
  return lockfiles.find(([, lockfile]) => fs.existsSync(path.join(projectRoot, lockfile)))?.[0]
}

function readPagesConfig(projectRoot: string, diagnostics: ProjectFieldDiagnostic[]): PagesConfig {
  const result = readJsonFile(path.join(projectRoot, 'pages.json'))
  if (!result.exists)
    return {}
  if (result.error) {
    diagnostics.push({ field: 'pagesJson', level: 'warning', message: result.error, path: 'pages.json' })
    return {}
  }
  return isRecord(result.value) ? result.value as PagesConfig : {}
}

function readPackageInfo(
  projectRoot: string,
  relativePackageJson: string,
  field: ProjectFieldDiagnostic['field'],
  diagnostics: ProjectFieldDiagnostic[],
  warnWhenMissing = true,
): PackageInfo {
  const result = readJsonFile(path.join(projectRoot, relativePackageJson))
  if (!result.exists) {
    if (warnWhenMissing) {
      diagnostics.push({ field, level: 'warning', message: `${relativePackageJson} was not found.`, path: relativePackageJson })
    }
    return {}
  }
  if (result.error || !isRecord(result.value)) {
    diagnostics.push({ field, level: 'warning', message: result.error ?? `${relativePackageJson} must contain a JSON object.`, path: relativePackageJson })
    return {}
  }
  return {
    name: asNonEmptyString(result.value.name),
    version: asNonEmptyString(result.value.version),
    packageJson: relativePackageJson,
  }
}

function getSubpackageRoots(pages: PagesConfig): string[] {
  const entries = pages.subPackages ?? pages.subpackages ?? []
  return [...new Set(entries.flatMap((entry) => {
    const root = asNonEmptyString(entry?.root)
    return root ? [root.replace(/^\/+|\/+$/g, '')] : []
  }))]
}

function readJsonFile(filename: string): { exists: boolean, value?: unknown, error?: string } {
  if (!fs.existsSync(filename))
    return { exists: false }
  try {
    return { exists: true, value: JSON.parse(fs.readFileSync(filename, 'utf8')) }
  }
  catch (error) {
    return { exists: true, error: error instanceof Error ? error.message : String(error) }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function asNonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined
}

function toRelativePath(value: string): string {
  return value.split(path.sep).join('/')
}

export interface ProjectPackageQuery {
  path?: string
  packageName?: string
}

export type ProjectPackageDetails
  = | { found: false, error: 'package-not-found' }
    | {
      found: true
      scope: 'main' | 'subpackage'
      root: string
      name?: string
      version?: string
      packageJson?: string
      modules: number
      relations: number
      subpackages: number
    }

export function describeProjectPackage(projectRoot: string, query: ProjectPackageQuery): ProjectPackageDetails {
  const manifest = readProjectManifest(projectRoot)
  const candidates = [
    { scope: 'main' as const, root: '.', ...manifest.packages.main },
    ...manifest.packages.subpackages.map(subpackage => ({ scope: 'subpackage' as const, ...subpackage })),
  ]
  const match = candidates.find((candidate) => {
    if (query.path && candidate.packageJson === query.path)
      return true
    if (query.packageName && candidate.name === query.packageName)
      return true
    return false
  })
  if (!match)
    return { found: false, error: 'package-not-found' }
  const reports = loadOptimizerReports(projectRoot)
  const stage = reports.after ?? reports.plan ?? reports.before
  const nodes = Array.isArray(stage?.nodes) ? stage?.nodes ?? [] : []
  const links = Array.isArray(stage?.links) ? stage?.links ?? [] : []
  const moduleIds = new Set<string>()
  let modules = 0
  for (const node of nodes) {
    if (!node || typeof node !== 'object')
      continue
    const record = node as Record<string, unknown>
    const belongs = (query.packageName && record.packageName === query.packageName)
      || (query.path && typeof record.packageJson === 'string' && record.packageJson === query.path)
      || (match.scope === 'subpackage' && record.subpackage === match.root)
      || (match.scope === 'main' && record.scope === 'main')
    if (belongs) {
      modules += 1
      if (typeof record.id === 'string')
        moduleIds.add(record.id)
    }
  }
  let relations = 0
  for (const link of links) {
    if (!link || typeof link !== 'object')
      continue
    const record = link as Record<string, unknown>
    if ((typeof record.source === 'string' && moduleIds.has(record.source)) || (typeof record.target === 'string' && moduleIds.has(record.target)))
      relations += 1
  }
  return {
    found: true,
    scope: match.scope,
    root: match.root,
    name: match.name,
    version: match.version,
    packageJson: match.packageJson,
    modules,
    relations,
    subpackages: manifest.packages.subpackages.length,
  }
}
