import fs from 'node:fs'
import path from 'node:path'
import { getAvailableReportStages, type ReportStage } from './report'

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
  if (!result.exists) return {}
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

function readJsonFile(filename: string): { exists: boolean; value?: unknown; error?: string } {
  if (!fs.existsSync(filename)) return { exists: false }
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
  return value.replaceAll(path.sep, '/')
}
