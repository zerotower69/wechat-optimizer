import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

export type PackageManagerName = 'pnpm' | 'npm' | 'yarn' | 'bun' | 'unknown'
export type PackageManagerDetectionSource = 'package-manager' | 'lockfile' | 'node-modules' | 'environment' | 'unknown'

export interface PackageManagerDetection {
  name: PackageManagerName
  version?: string
  source: PackageManagerDetectionSource
  rootDir: string
  evidence: string[]
}

interface PackageManagerCandidate {
  name: Exclude<PackageManagerName, 'unknown'>
  version?: string
}

const packageManagerNames = new Set<PackageManagerCandidate['name']>(['pnpm', 'npm', 'yarn', 'bun'])

const lockfileCandidates: Array<{
  name: PackageManagerCandidate['name']
  files: string[]
}> = [
  { name: 'pnpm', files: ['pnpm-lock.yaml', 'pnpm-workspace.yaml'] },
  { name: 'yarn', files: ['yarn.lock', '.yarnrc.yml', '.pnp.cjs', '.pnp.data.json'] },
  { name: 'npm', files: ['package-lock.json', 'npm-shrinkwrap.json'] },
  { name: 'bun', files: ['bun.lock', 'bun.lockb'] },
]

function parsePackageManagerSpec(value: unknown): PackageManagerCandidate | undefined {
  if (typeof value !== 'string') {
    return undefined
  }

  const [name, ...versionParts] = value.trim().split('@')
  if (!packageManagerNames.has(name as PackageManagerCandidate['name'])) {
    return undefined
  }

  const version = versionParts.join('@') || undefined
  return {
    name: name as PackageManagerCandidate['name'],
    version,
  }
}

function readPackageManagerField(rootDir: string): PackageManagerCandidate | undefined {
  try {
    const packageJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8')) as { packageManager?: unknown }
    return parsePackageManagerSpec(packageJson.packageManager)
  }
  catch {
    return undefined
  }
}

function detectFromLockfiles(rootDir: string): { candidate?: PackageManagerCandidate, evidence: string[] } {
  for (const item of lockfileCandidates) {
    const evidence = item.files.filter(file => fs.existsSync(path.join(rootDir, file)))
    if (evidence.length > 0) {
      return {
        candidate: { name: item.name },
        evidence,
      }
    }
  }

  return { evidence: [] }
}

function detectFromNodeModules(rootDir: string): { candidate?: PackageManagerCandidate, evidence: string[] } {
  const candidates: Array<{ name: PackageManagerCandidate['name'], files: string[] }> = [
    { name: 'pnpm', files: ['node_modules/.pnpm'] },
    { name: 'yarn', files: ['node_modules/.yarn-state.yml', '.pnp.cjs'] },
    { name: 'bun', files: ['node_modules/.bun'] },
  ]

  for (const item of candidates) {
    const evidence = item.files.filter(file => fs.existsSync(path.join(rootDir, file)))
    if (evidence.length > 0) {
      return {
        candidate: { name: item.name },
        evidence,
      }
    }
  }

  return { evidence: [] }
}

function detectFromEnvironment(environment: NodeJS.ProcessEnv): PackageManagerCandidate | undefined {
  const userAgent = environment.npm_config_user_agent?.match(/(?:^|\s)(pnpm|npm|yarn|bun)\/(\S+)/)
  if (userAgent) {
    return { name: userAgent[1] as PackageManagerCandidate['name'], version: userAgent[2] }
  }

  const execPath = environment.npm_execpath?.replace(/\\/g, '/').split('/').pop() || ''
  const executable = execPath.match(/^(pnpm|npm|yarn|bun)(?:\.c?js)?$/)
  if (executable) {
    return { name: executable[1] as PackageManagerCandidate['name'] }
  }

  return undefined
}

export function detectPackageManager(projectRoot: string, environment: NodeJS.ProcessEnv = process.env): PackageManagerDetection {
  const rootDir = path.resolve(projectRoot)
  const declared = readPackageManagerField(rootDir)
  if (declared) {
    return {
      ...declared,
      source: 'package-manager',
      rootDir,
      evidence: ['package.json#packageManager'],
    }
  }

  const lockfile = detectFromLockfiles(rootDir)
  if (lockfile.candidate) {
    return {
      ...lockfile.candidate,
      source: 'lockfile',
      rootDir,
      evidence: lockfile.evidence,
    }
  }

  const nodeModules = detectFromNodeModules(rootDir)
  if (nodeModules.candidate) {
    return {
      ...nodeModules.candidate,
      source: 'node-modules',
      rootDir,
      evidence: nodeModules.evidence,
    }
  }

  const environmentCandidate = detectFromEnvironment(environment)
  if (environmentCandidate) {
    return {
      ...environmentCandidate,
      source: 'environment',
      rootDir,
      evidence: ['npm_config_user_agent/npm_execpath'],
    }
  }

  return {
    name: 'unknown',
    source: 'unknown',
    rootDir,
    evidence: [],
  }
}
