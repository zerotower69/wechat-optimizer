import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'

export interface ProjectNodeRuntime {
  requestedVersion?: string
  resolvedVersion?: string
  source?: '.nvmrc' | '.node-version' | 'package.json#engines.node' | 'current'
  binDirectory?: string
  nvmDirectory: string
  nvmInstalled: boolean
  installedVersions: readonly string[]
  status: 'ready' | 'missing-nvm' | 'missing-version'
  exact: boolean
}

function normalizeVersion(value: string): string | undefined {
  const match = value.trim().match(/^v?(\d+(?:\.\d+){0,2})/)
  return match?.[1]
}

function versionParts(value: string): number[] {
  return value.split('.').map(part => Number.parseInt(part, 10) || 0)
}

function compareVersions(left: string, right: string): number {
  const leftParts = versionParts(left)
  const rightParts = versionParts(right)
  for (let index = 0; index < Math.max(leftParts.length, rightParts.length); index += 1) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0)
    if (difference)
      return difference
  }
  return 0
}

function readRequestedVersion(root: string): Pick<ProjectNodeRuntime, 'requestedVersion' | 'source'> {
  for (const source of ['.nvmrc', '.node-version'] as const) {
    try {
      const requestedVersion = normalizeVersion(fs.readFileSync(path.join(root, source), 'utf8'))
      if (requestedVersion)
        return { requestedVersion, source }
    }
    catch {}
  }
  try {
    const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { engines?: { node?: unknown } }
    if (typeof packageJson.engines?.node === 'string') {
      const requestedVersion = normalizeVersion(packageJson.engines.node.replace(/^\D*/, ''))
      if (requestedVersion)
        return { requestedVersion, source: 'package.json#engines.node' }
    }
  }
  catch {}
  const requestedVersion = normalizeVersion(process.version)
  return requestedVersion ? { requestedVersion, source: 'current' } : {}
}

export function resolveProjectNodeRuntime(
  root: string,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): ProjectNodeRuntime {
  const requested = readRequestedVersion(root)
  const nvmDirectory = environment.NVM_DIR ?? path.join(environment.HOME ?? os.homedir(), '.nvm')
  const nvmInstalled = fs.existsSync(path.join(nvmDirectory, 'nvm.sh'))
  const versionsDirectory = path.join(nvmDirectory, 'versions', 'node')
  const requestedMajor = requested.requestedVersion ? versionParts(requested.requestedVersion)[0] : undefined
  let candidates: string[] = []
  try {
    candidates = fs.readdirSync(versionsDirectory)
      .map(name => normalizeVersion(name))
      .filter((version): version is string => !!version)
      .filter(version => fs.existsSync(path.join(versionsDirectory, `v${version}`, 'bin', process.platform === 'win32' ? 'node.exe' : 'node')))
      .sort(compareVersions)
      .reverse()
  }
  catch {}

  const matchingCandidates = requestedMajor === undefined ? candidates : candidates.filter(version => versionParts(version)[0] === requestedMajor)
  const resolvedVersion = requested.requestedVersion && matchingCandidates.includes(requested.requestedVersion)
    ? requested.requestedVersion
    : matchingCandidates[0]
  if (!resolvedVersion) {
    return {
      ...requested,
      nvmDirectory,
      nvmInstalled,
      installedVersions: candidates,
      status: nvmInstalled ? 'missing-version' : 'missing-nvm',
      exact: false,
    }
  }
  return {
    ...requested,
    resolvedVersion,
    binDirectory: path.join(versionsDirectory, `v${resolvedVersion}`, 'bin'),
    nvmDirectory,
    nvmInstalled,
    installedVersions: candidates,
    status: nvmInstalled ? 'ready' : 'missing-nvm',
    exact: resolvedVersion === requested.requestedVersion,
  }
}

export function createNodeRuntimeEnvironment(
  runtime: ProjectNodeRuntime,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Readonly<Record<string, string>> {
  if (!runtime.binDirectory)
    return {}
  const pathKey = Object.keys(environment).find(key => key.toLowerCase() === 'path') ?? 'PATH'
  const currentPath = environment[pathKey]
  return { [pathKey]: currentPath ? `${runtime.binDirectory}${path.delimiter}${currentPath}` : runtime.binDirectory }
}

export function resolveNodeRuntimeExecutable(runtime: ProjectNodeRuntime, executable: string): string {
  if (!runtime.binDirectory || path.isAbsolute(executable))
    return executable
  const candidate = path.join(runtime.binDirectory, process.platform === 'win32' ? `${executable}.cmd` : executable)
  return fs.existsSync(candidate) ? candidate : executable
}
