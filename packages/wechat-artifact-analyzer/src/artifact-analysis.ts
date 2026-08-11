import type {
  WechatArtifactAnalysisOptions,
  WechatArtifactAnalysisReport,
  WechatArtifactFile,
  WechatPackageSummary,
} from './types'
import fs from 'node:fs'
import path from 'node:path'
import { inspectOfficialTools, redactDiagnosticMessage, runOfficialMeasurement } from './official-tools'

export type MeasurementKind = 'official' | 'estimated'

export interface MeasurementDiagnostic {
  code: 'PRIVATE_KEY_MISSING' | 'APPID_MISSING' | 'OFFICIAL_MEASUREMENT_FAILED'
  message: string
  severity: 'warning' | 'error'
}

export interface WechatMeasurement {
  schemaVersion: 1
  measurement: MeasurementKind
  stage: 'before' | 'after'
  appid?: string
  appidSource: 'project.config.json' | 'missing'
  projectDir: string
  projectDirSource: 'input'
  artifactDir: string
  outputDir: string
  diagnostics: MeasurementDiagnostic[]
  totals: { size: number, fileCount: number }
  packages: Array<{ root: string, size: number, fileCount: number }>
}

export interface MeasureWechatSizeOptions {
  projectDir: string
  artifactDir: string
  stage: 'before' | 'after'
  outputDir?: string
  officialMeasure?: (options: { appid: string, projectDir: string, artifactDir: string, privateKeyPath: string }) => Promise<unknown>
}

function collectFiles(rootDir: string, currentDir = rootDir): string[] {
  return fs.readdirSync(currentDir, { withFileTypes: true }).flatMap((entry) => {
    const absolutePath = path.join(currentDir, entry.name)
    return entry.isDirectory() ? collectFiles(rootDir, absolutePath) : [absolutePath]
  })
}

function readSubpackageRoots(appJson: Record<string, unknown>): string[] {
  const entries = appJson.subpackages ?? appJson.subPackages
  if (!Array.isArray(entries))
    return []
  return entries.flatMap((entry) => {
    if (!entry || typeof entry !== 'object')
      return []
    const root = (entry as Record<string, unknown>).root
    return typeof root === 'string' && root.length > 0 ? [root.replace(/^\/+|\/+$/g, '')] : []
  })
}

function resolvePackageRoot(relativePath: string, subpackageRoots: string[]) {
  const match = [...subpackageRoots]
    .sort((left, right) => right.length - left.length)
    .find(root => relativePath === root || relativePath.startsWith(`${root}/`))
  return match ?? 'main'
}

function createPackageSummaries(files: WechatArtifactFile[]): WechatPackageSummary[] {
  const groups = new Map<string, WechatPackageSummary>()
  for (const file of files) {
    const current = groups.get(file.packageRoot) ?? {
      root: file.packageRoot,
      scope: file.scope,
      fileCount: 0,
      size: 0,
      files: [],
    }
    current.fileCount += 1
    current.size += file.size
    current.files.push(file)
    groups.set(file.packageRoot, current)
  }
  return [...groups.values()].sort((left, right) => right.size - left.size || left.root.localeCompare(right.root))
}

export async function analyzeWechatArtifacts(options: WechatArtifactAnalysisOptions): Promise<WechatArtifactAnalysisReport> {
  const artifactDir = path.resolve(options.artifactDir)
  const appJsonPath = path.join(artifactDir, 'app.json')
  if (!fs.existsSync(appJsonPath)) {
    throw new Error(`WeChat artifact app.json was not found: ${appJsonPath}`)
  }

  const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8')) as Record<string, unknown>
  const subpackages = readSubpackageRoots(appJson)
  const files = collectFiles(artifactDir).map((absolutePath): WechatArtifactFile => {
    const relativePath = path.relative(artifactDir, absolutePath).split(path.sep).join('/')
    const packageRoot = resolvePackageRoot(relativePath, subpackages)
    return {
      path: relativePath,
      packageRoot,
      scope: packageRoot === 'main' ? 'main' : 'subpackage',
      size: fs.statSync(absolutePath).size,
      extension: path.extname(relativePath),
    }
  })
  const packages = createPackageSummaries(files)
  const mainPackage = packages.find(item => item.root === 'main')
  const report: WechatArtifactAnalysisReport = {
    schemaVersion: 1,
    source: 'wechat-artifact',
    generatedAt: new Date().toISOString(),
    artifactDir,
    appJson: {
      pages: Array.isArray(appJson.pages) ? appJson.pages.filter((page): page is string => typeof page === 'string') : [],
      subpackages,
    },
    packages,
    mainPackage,
    subpackages: packages.filter(item => item.scope === 'subpackage'),
    totals: {
      fileCount: files.length,
      size: files.reduce((total, file) => total + file.size, 0),
    },
    officialTools: options.inspectOfficialTools === false ? [] : await inspectOfficialTools(),
  }

  if (options.output) {
    const outputPath = path.resolve(options.output)
    fs.mkdirSync(path.dirname(outputPath), { recursive: true })
    fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  }
  return report
}

export async function measureWechatSize(options: MeasureWechatSizeOptions): Promise<WechatMeasurement> {
  const projectDir = path.resolve(options.projectDir)
  const artifactDir = path.resolve(options.artifactDir)
  const projectConfigPath = path.join(projectDir, 'project.config.json')
  const projectConfig = readJson(projectConfigPath)
  const appid = typeof projectConfig?.appid === 'string' && projectConfig.appid.length > 0 ? projectConfig.appid : undefined
  const privateKeyPath = path.join(projectDir, 'privatekey')
  const diagnostics: MeasurementDiagnostic[] = []
  if (!appid)
    diagnostics.push({ code: 'APPID_MISSING', message: 'project.config.json does not contain an appid.', severity: 'warning' })

  const base = createEstimatedMeasurement(artifactDir, projectDir, options.stage, options.outputDir, appid, diagnostics)
  if (!appid || !fs.existsSync(privateKeyPath)) {
    if (!fs.existsSync(privateKeyPath))
      diagnostics.push({ code: 'PRIVATE_KEY_MISSING', message: 'privatekey is missing; using estimated measurement.', severity: 'warning' })
    return base
  }

  try {
    const official = await runOfficialMeasurement({
      appid,
      projectDir,
      artifactDir,
      privateKeyPath,
      runner: options.officialMeasure,
    })
    return { ...base, ...official, measurement: 'official', diagnostics }
  }
  catch (error) {
    diagnostics.push({
      code: 'OFFICIAL_MEASUREMENT_FAILED',
      message: `Official measurement failed; using estimated measurement. Reason: ${redactDiagnosticMessage(error instanceof Error ? error.message : String(error), projectDir)}`,
      severity: 'warning',
    })
    return base
  }
}

function createEstimatedMeasurement(artifactDir: string, projectDir: string, stage: 'before' | 'after', outputDir: string | undefined, appid: string | undefined, diagnostics: MeasurementDiagnostic[]): WechatMeasurement {
  const artifact = readArtifactSummary(artifactDir)
  return {
    schemaVersion: 1,
    measurement: 'estimated',
    stage,
    appid,
    appidSource: appid ? 'project.config.json' : 'missing',
    projectDir,
    projectDirSource: 'input',
    artifactDir,
    outputDir: path.resolve(outputDir ?? artifactDir),
    packages: artifact.packages,
    totals: artifact.totals,
    diagnostics,
  }
}

function readArtifactSummary(artifactDir: string) {
  const appJsonPath = path.join(artifactDir, 'app.json')
  if (!fs.existsSync(appJsonPath))
    throw new Error(`WeChat artifact app.json was not found: ${artifactDir}`)
  const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8')) as Record<string, unknown>
  const subpackages = readSubpackageRoots(appJson)
  const files = collectFiles(artifactDir).map((absolutePath): WechatArtifactFile => {
    const relativePath = path.relative(artifactDir, absolutePath).split(path.sep).join('/')
    const packageRoot = resolvePackageRoot(relativePath, subpackages)
    return { path: relativePath, packageRoot, scope: packageRoot === 'main' ? 'main' : 'subpackage', size: fs.statSync(absolutePath).size, extension: path.extname(relativePath) }
  })
  const packages = createPackageSummaries(files)
  return { packages: packages.map(({ root, scope, fileCount, size }) => ({ root, scope, fileCount, size })), totals: { fileCount: files.length, size: files.reduce((total, file) => total + file.size, 0) } }
}

function readJson(filename: string): Record<string, unknown> | undefined {
  if (!fs.existsSync(filename))
    return undefined
  try {
    const value = JSON.parse(fs.readFileSync(filename, 'utf8'))
    return value && typeof value === 'object' ? value as Record<string, unknown> : undefined
  }
  catch {
    return undefined
  }
}
