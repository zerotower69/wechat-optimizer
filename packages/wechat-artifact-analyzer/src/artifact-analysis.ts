import type {
  WechatArtifactAnalysisOptions,
  WechatArtifactAnalysisReport,
  WechatArtifactFile,
  WechatPackageSummary,
} from './types'
import fs from 'node:fs'
import path from 'node:path'
import { inspectOfficialTools } from './official-tools'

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
    officialTools: await inspectOfficialTools(),
  }

  if (options.output) {
    const outputPath = path.resolve(options.output)
    fs.mkdirSync(path.dirname(outputPath), { recursive: true })
    fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  }
  return report
}
