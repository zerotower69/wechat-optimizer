import type { FetchLike } from '@kaitow/wechat-optimizer-core'
import type { DependencyRegistryInfo, TerminalRegistryInfo } from './npmrc'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { nodeFetch } from '@kaitow/wechat-optimizer-core'
import { intersects, rcompare, satisfies, valid, validRange } from 'semver'
import { projectNpmrcRevisionSource, resolveDependencyRegistry, resolveTerminalRegistry } from './npmrc'

export type DependencySection = 'dependencies' | 'devDependencies' | 'optionalDependencies' | 'peerDependencies'
export type SupportedPackageManager = 'pnpm' | 'npm' | 'yarn' | 'bun'

export interface ProjectDependency {
  name: string
  current: string
  section: DependencySection
  registry: DependencyRegistryInfo
}

export interface ProjectDependencies {
  project: { name?: string, version?: string }
  packageJson: 'package.json'
  packageManager: SupportedPackageManager
  revision: string
  npmrc?: '.npmrc'
  environment: {
    nodeVersion: string
    registry: TerminalRegistryInfo
  }
  dependencies: ProjectDependency[]
}

export interface PackageVersions {
  name: string
  latest?: string
  tags: Record<string, string>
  versions: string[]
  modifiedAt?: string
  registry: DependencyRegistryInfo
}

export type PeerCompatibilityStatus = 'compatible' | 'incompatible' | 'missing' | 'unknown'

export interface PeerCompatibilityItem {
  name: string
  required: string
  optional: boolean
  installedVersion?: string
  declaredRange?: string
  status: PeerCompatibilityStatus
  reason: string
}

export interface DependencyCompatibility {
  name: string
  version: string
  compatible: boolean
  blocking: boolean
  peers: PeerCompatibilityItem[]
}

interface VersionManifest {
  peerDependencies: Record<string, string>
  optionalPeers: Set<string>
}

interface CachedPackument {
  summary: PackageVersions
  manifests: Map<string, VersionManifest>
}

export interface InstallDependencyInput {
  name: string
  version: string
  section: DependencySection
  confirmation: string
}

export interface InstallRunResult {
  exitCode: number
  stdout: string
  stderr: string
}

export type DependencyInstallRunner = (command: string, args: readonly string[], cwd: string) => Promise<InstallRunResult>

export class DependencyServiceError extends Error {
  constructor(public readonly code: string, message: string, public readonly status = 400, public readonly details?: unknown) {
    super(message)
  }
}

export class DependencyService {
  private readonly fetcher: FetchLike
  private readonly registryOverride?: string
  private readonly run: DependencyInstallRunner
  private readonly cache = new Map<string, { expiresAt: number, value: CachedPackument }>()
  private installing = false

  constructor(private readonly options: {
    root: string
    fetch?: FetchLike
    registryUrl?: string
    run?: DependencyInstallRunner
  }) {
    this.fetcher = options.fetch ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : nodeFetch)
    this.registryOverride = options.registryUrl
    this.run = options.run ?? runInstallCommand
  }

  manifest(): ProjectDependencies {
    return readProjectDependencies(this.options.root, this.registryOverride)
  }

  async versions(name: string): Promise<PackageVersions> {
    return (await this.packument(name)).summary
  }

  async compatibility(name: string, version: string): Promise<DependencyCompatibility> {
    const manifest = this.manifest()
    if (!manifest.dependencies.some(item => item.name === name))
      throw new DependencyServiceError('dependency-not-declared', 'Dependency is not declared in package.json.', 404)
    const registry = await this.packument(name)
    const target = registry.manifests.get(version)
    if (!target)
      throw new DependencyServiceError('version-not-found', 'Selected version is not published in the npm registry.', 404)
    const declared = new Map(manifest.dependencies.map(item => [item.name, item.current]))
    const peers = Object.entries(target.peerDependencies).map(([peerName, required]) => inspectPeerCompatibility({
      root: this.options.root,
      name: peerName,
      required,
      optional: target.optionalPeers.has(peerName),
      declaredRange: declared.get(peerName),
    }))
    const blocking = peers.some(peer => !peer.optional && peer.status !== 'compatible')
    return { name, version, compatible: !blocking, blocking, peers }
  }

  private async packument(name: string): Promise<CachedPackument> {
    const dependency = this.manifest().dependencies.find(item => item.name === name)
    if (!dependency)
      throw new DependencyServiceError('dependency-not-declared', 'Dependency is not declared in package.json.', 404)
    const registry = resolveDependencyRegistry(this.options.root, name, this.registryOverride)
    const cacheKey = `${registry.info.url}\0${name}`
    const cached = this.cache.get(cacheKey)
    if (cached && cached.expiresAt > Date.now())
      return cached.value
    const response = await this.fetcher(`${registry.info.url}/${encodeURIComponent(name)}`, {
      headers: {
        Accept: 'application/vnd.npm.install-v1+json',
        ...(registry.authorization ? { Authorization: registry.authorization } : {}),
      },
      signal: AbortSignal.timeout(12_000),
    })
    if (response.status === 404)
      throw new DependencyServiceError('package-not-found', 'Package was not found in the npm registry.', 404)
    if (!response.ok)
      throw new DependencyServiceError('registry-unavailable', `npm registry request failed (${response.status}).`, 502)
    const packument = await response.json() as Record<string, unknown>
    const versionsRecord = asRecord(packument.versions)
    const versions = Object.keys(versionsRecord).filter(version => Boolean(valid(version))).sort(rcompare)
    const tags = Object.fromEntries(Object.entries(asRecord(packument['dist-tags'])).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
    const time = asRecord(packument.time)
    const summary: PackageVersions = {
      name,
      latest: typeof tags.latest === 'string' ? tags.latest : versions[0],
      tags,
      versions,
      registry: registry.info,
      ...(typeof time.modified === 'string' ? { modifiedAt: time.modified } : {}),
    }
    const manifests = new Map<string, VersionManifest>()
    for (const version of versions) {
      const versionManifest = asRecord(versionsRecord[version])
      const peerDependencies = Object.fromEntries(Object.entries(asRecord(versionManifest.peerDependencies)).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
      const peerDependenciesMeta = asRecord(versionManifest.peerDependenciesMeta)
      manifests.set(version, {
        peerDependencies,
        optionalPeers: new Set(Object.entries(peerDependenciesMeta).filter(([, meta]) => asRecord(meta).optional === true).map(([peerName]) => peerName)),
      })
    }
    const value = { summary, manifests }
    this.cache.set(cacheKey, { value, expiresAt: Date.now() + 5 * 60_000 })
    return value
  }

  async install(input: InstallDependencyInput) {
    if (this.installing)
      throw new DependencyServiceError('install-in-progress', 'Another dependency installation is already running.', 409)
    const manifest = this.manifest()
    const dependency = manifest.dependencies.find(item => item.name === input.name && item.section === input.section)
    if (!dependency)
      throw new DependencyServiceError('dependency-not-declared', 'Dependency is not declared in the requested package.json section.', 404)
    if (input.confirmation !== `${input.name}@${input.version}`)
      throw new DependencyServiceError('install-confirmation-required', 'Exact package and version confirmation is required.', 400)
    const registry = await this.versions(input.name)
    if (!registry.versions.includes(input.version))
      throw new DependencyServiceError('version-not-found', 'Selected version is not published in the npm registry.', 404)
    const compatibility = await this.compatibility(input.name, input.version)
    if (compatibility.blocking)
      throw new DependencyServiceError('peer-dependency-incompatible', 'Selected version has incompatible peer dependencies.', 409, compatibility)
    const { command, args } = createInstallCommand(manifest.packageManager, input)
    this.installing = true
    try {
      const result = await this.run(command, args, this.options.root)
      if (result.exitCode !== 0)
        throw new DependencyServiceError('install-failed', trimOutput(result.stderr || result.stdout) || 'Package manager exited with an error.', 500)
      return {
        installed: true as const,
        name: input.name,
        version: input.version,
        section: input.section,
        packageManager: manifest.packageManager,
        revision: readProjectDependencies(this.options.root).revision,
        output: trimOutput(result.stdout),
      }
    }
    finally {
      this.installing = false
    }
  }
}

function inspectPeerCompatibility(input: { root: string, name: string, required: string, optional: boolean, declaredRange?: string }): PeerCompatibilityItem {
  const installedVersion = readInstalledVersion(input.root, input.name)
  const base = {
    name: input.name,
    required: input.required,
    optional: input.optional,
    ...(installedVersion ? { installedVersion } : {}),
    ...(input.declaredRange ? { declaredRange: input.declaredRange } : {}),
  }
  if (!validRange(input.required))
    return { ...base, status: 'unknown', reason: `无法识别目标版本要求的范围 ${input.required}。` }
  if (installedVersion) {
    if (!valid(installedVersion))
      return { ...base, status: 'unknown', reason: `已安装版本 ${installedVersion} 不是标准 SemVer。` }
    return satisfies(installedVersion, input.required, { includePrerelease: true })
      ? { ...base, status: 'compatible', reason: `已安装版本 ${installedVersion} 满足 ${input.required}。` }
      : { ...base, status: 'incompatible', reason: `已安装版本 ${installedVersion} 不满足 ${input.required}。` }
  }
  if (input.declaredRange) {
    if (!validRange(input.declaredRange))
      return { ...base, status: 'unknown', reason: `项目声明范围 ${input.declaredRange} 不是标准 SemVer。` }
    return intersects(input.declaredRange, input.required, { includePrerelease: true })
      ? { ...base, status: 'compatible', reason: `项目声明范围 ${input.declaredRange} 与 ${input.required} 相交。` }
      : { ...base, status: 'incompatible', reason: `项目声明范围 ${input.declaredRange} 与 ${input.required} 不相交。` }
  }
  return {
    ...base,
    status: 'missing',
    reason: input.optional ? '可选 Peer 依赖未安装或声明。' : '必需 Peer 依赖未安装且未在 package.json 声明。',
  }
}

function readInstalledVersion(root: string, name: string): string | undefined {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', name, 'package.json'), 'utf8')) as Record<string, unknown>
    return typeof raw.version === 'string' ? raw.version : undefined
  }
  catch {
    return undefined
  }
}

export function readProjectDependencies(root: string, registryOverride?: string): ProjectDependencies {
  const packageJsonPath = path.join(root, 'package.json')
  let source: string
  try {
    source = fs.readFileSync(packageJsonPath, 'utf8')
  }
  catch {
    throw new DependencyServiceError('package-json-not-found', 'Project package.json was not found.', 404)
  }
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(source) as Record<string, unknown>
  }
  catch {
    throw new DependencyServiceError('package-json-invalid', 'Project package.json is invalid JSON.', 500)
  }
  const sections: DependencySection[] = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']
  const npmrc = projectNpmrcRevisionSource(root)
  return {
    project: {
      ...(typeof raw.name === 'string' ? { name: raw.name } : {}),
      ...(typeof raw.version === 'string' ? { version: raw.version } : {}),
    },
    packageJson: 'package.json',
    packageManager: detectPackageManager(root, raw.packageManager),
    revision: createHash('sha256').update(source).update('\0').update(npmrc.source).digest('hex'),
    ...(npmrc.npmrc ? { npmrc: npmrc.npmrc } : {}),
    environment: {
      nodeVersion: process.version,
      registry: resolveTerminalRegistry(root),
    },
    dependencies: sections.flatMap(section => Object.entries(asRecord(raw[section])).sort(([left], [right]) => left.localeCompare(right)).flatMap(([name, current]) => typeof current === 'string' ? [{ name, current, section, registry: resolveDependencyRegistry(root, name, registryOverride).info }] : [])),
  }
}

export function createInstallCommand(packageManager: SupportedPackageManager, input: Pick<InstallDependencyInput, 'name' | 'version' | 'section'>) {
  const spec = `${input.name}@${input.version}`
  const sectionFlag = installSectionFlag(packageManager, input.section)
  switch (packageManager) {
    case 'pnpm':
      return { command: 'pnpm', args: ['add', spec, '--save-exact', ...sectionFlag] }
    case 'yarn':
      return { command: 'yarn', args: ['add', spec, '--exact', ...sectionFlag] }
    case 'bun':
      return { command: 'bun', args: ['add', spec, '--exact', ...sectionFlag] }
    default:
      return { command: 'npm', args: ['install', spec, '--save-exact', ...sectionFlag] }
  }
}

function detectPackageManager(root: string, value: unknown): SupportedPackageManager {
  if (typeof value === 'string') {
    const name = value.split('@')[0]
    if (name === 'pnpm' || name === 'npm' || name === 'yarn' || name === 'bun')
      return name
  }
  if (fs.existsSync(path.join(root, 'pnpm-lock.yaml')))
    return 'pnpm'
  if (fs.existsSync(path.join(root, 'yarn.lock')))
    return 'yarn'
  if (fs.existsSync(path.join(root, 'bun.lock')) || fs.existsSync(path.join(root, 'bun.lockb')))
    return 'bun'
  return 'npm'
}

function installSectionFlag(packageManager: SupportedPackageManager, section: DependencySection): string[] {
  if (section === 'dependencies')
    return []
  if (section === 'devDependencies')
    return packageManager === 'bun' ? ['--dev'] : ['--save-dev']
  if (section === 'optionalDependencies')
    return packageManager === 'yarn' || packageManager === 'bun' ? ['--optional'] : ['--save-optional']
  return packageManager === 'yarn' || packageManager === 'bun' ? ['--peer'] : ['--save-peer']
}

function runInstallCommand(command: string, args: readonly string[], cwd: string): Promise<InstallRunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      child.kill('SIGTERM')
      reject(new DependencyServiceError('install-timeout', 'Dependency installation timed out.', 504))
    }, 3 * 60_000)
    child.stdout?.on('data', chunk => (stdout += String(chunk)))
    child.stderr?.on('data', chunk => (stderr += String(chunk)))
    child.once('error', (error) => {
      clearTimeout(timer)
      reject(new DependencyServiceError('package-manager-unavailable', error.message, 500))
    })
    child.once('close', (exitCode) => {
      clearTimeout(timer)
      resolve({ exitCode: exitCode ?? 1, stdout, stderr })
    })
  })
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function trimOutput(value: string): string {
  return value.slice(-12_000).replace(/\/(?:Users|home|private)\/\S+/g, '[PROJECT_PATH]').trim()
}
