import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'

export type DependencyRegistrySource = 'default' | 'project-npmrc' | 'override'

export interface DependencyRegistryInfo {
  url: string
  source: DependencyRegistrySource
  configFile?: '.npmrc'
  scope?: string
}

export interface ResolvedDependencyRegistry {
  info: DependencyRegistryInfo
  authorization?: string
}

export interface TerminalRegistryInfo {
  url: string
  source: 'environment' | 'project-npmrc' | 'user-npmrc' | 'default'
  configFile?: '.npmrc' | '~/.npmrc'
}

interface NpmrcAuthRule {
  prefix: string
  authorization: string
}

interface ProjectNpmConfig {
  npmrc?: '.npmrc'
  defaultRegistry: string
  scopedRegistries: Map<string, string>
  authRules: NpmrcAuthRule[]
  source: string
}

const DEFAULT_REGISTRY = 'https://registry.npmjs.org'

export function resolveDependencyRegistry(root: string, packageName: string, overrideUrl?: string): ResolvedDependencyRegistry {
  if (overrideUrl) {
    return {
      info: { url: normalizeRegistryUrl(overrideUrl, DEFAULT_REGISTRY), source: 'override' },
    }
  }

  const config = readProjectNpmConfig(root)
  const scope = packageScope(packageName)
  const scopedRegistry = scope ? config.scopedRegistries.get(scope) : undefined
  const registryUrl = scopedRegistry ?? config.defaultRegistry
  return {
    info: {
      url: registryUrl,
      source: config.npmrc ? 'project-npmrc' : 'default',
      ...(config.npmrc ? { configFile: config.npmrc } : {}),
      ...(scopedRegistry && scope ? { scope } : {}),
    },
    authorization: resolveAuthorization(registryUrl, config.authRules),
  }
}

export function projectNpmrcRevisionSource(root: string): { npmrc?: '.npmrc', source: string } {
  const config = readProjectNpmConfig(root)
  return { ...(config.npmrc ? { npmrc: config.npmrc } : {}), source: config.source }
}

export function resolveTerminalRegistry(root: string, options: { env?: NodeJS.ProcessEnv, homeDir?: string } = {}): TerminalRegistryInfo {
  const env = options.env ?? process.env
  const environmentRegistry = env.npm_config_registry ?? env.NPM_CONFIG_REGISTRY
  if (environmentRegistry) {
    return {
      url: normalizeRegistryUrl(environmentRegistry, DEFAULT_REGISTRY),
      source: 'environment',
    }
  }

  const projectSource = readNpmrcFile(path.join(root, '.npmrc'))
  const projectRegistry = parseNpmrc(projectSource).get('registry')
  if (projectRegistry) {
    return {
      url: normalizeRegistryUrl(projectRegistry, DEFAULT_REGISTRY),
      source: 'project-npmrc',
      configFile: '.npmrc',
    }
  }

  const configuredUserPath = env.npm_config_userconfig ?? env.NPM_CONFIG_USERCONFIG
  const userPath = configuredUserPath || path.join(options.homeDir ?? os.homedir(), '.npmrc')
  const userRegistry = parseNpmrc(readNpmrcFile(userPath)).get('registry')
  if (userRegistry) {
    return {
      url: normalizeRegistryUrl(userRegistry, DEFAULT_REGISTRY),
      source: 'user-npmrc',
      configFile: '~/.npmrc',
    }
  }

  return { url: DEFAULT_REGISTRY, source: 'default' }
}

function readProjectNpmConfig(root: string): ProjectNpmConfig {
  const npmrcPath = path.join(root, '.npmrc')
  const source = readNpmrcFile(npmrcPath)
  if (!fs.existsSync(npmrcPath))
    return { defaultRegistry: DEFAULT_REGISTRY, scopedRegistries: new Map(), authRules: [], source }

  const values = parseNpmrc(source)
  const defaultRegistry = normalizeRegistryUrl(values.get('registry'), DEFAULT_REGISTRY)
  const scopedRegistries = new Map<string, string>()
  const authRules: NpmrcAuthRule[] = []

  for (const [key, value] of values) {
    const scoped = key.match(/^(@[^:]+):registry$/)
    if (scoped) {
      scopedRegistries.set(scoped[1], normalizeRegistryUrl(value, defaultRegistry))
      continue
    }
    const auth = key.match(/^(\/\/.+\/):(_authToken|_auth)$/)
    if (!auth || !value)
      continue
    authRules.push({
      prefix: auth[1].toLowerCase(),
      authorization: auth[2] === '_authToken' ? `Bearer ${value}` : `Basic ${value}`,
    })
  }

  authRules.sort((left, right) => right.prefix.length - left.prefix.length)
  return { npmrc: '.npmrc', defaultRegistry, scopedRegistries, authRules, source }
}

function readNpmrcFile(filename: string): string {
  try {
    return fs.readFileSync(filename, 'utf8')
  }
  catch {
    return ''
  }
}

function parseNpmrc(source: string): Map<string, string> {
  const values = new Map<string, string>()
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#') || line.startsWith(';'))
      continue
    const separator = line.indexOf('=')
    if (separator <= 0)
      continue
    const key = line.slice(0, separator).trim()
    const value = stripQuotes(expandEnvironment(line.slice(separator + 1).trim()))
    values.set(key, value)
  }
  return values
}

function normalizeRegistryUrl(value: string | undefined, fallback: string): string {
  try {
    const parsed = new URL(value || fallback)
    parsed.username = ''
    parsed.password = ''
    parsed.search = ''
    parsed.hash = ''
    return parsed.toString().replace(/\/$/, '')
  }
  catch {
    return fallback
  }
}

function resolveAuthorization(registryUrl: string, authRules: NpmrcAuthRule[]): string | undefined {
  const parsed = new URL(registryUrl)
  const registryKey = `//${parsed.host}${parsed.pathname.endsWith('/') ? parsed.pathname : `${parsed.pathname}/`}`.toLowerCase()
  return authRules.find(rule => registryKey.startsWith(rule.prefix))?.authorization
}

function packageScope(packageName: string): string | undefined {
  return packageName.startsWith('@') ? packageName.slice(0, packageName.indexOf('/')) : undefined
}

function expandEnvironment(value: string): string {
  return value.replace(/\$\{([A-Z_]\w*)\}/gi, (_, name: string) => process.env[name] ?? '')
}

function stripQuotes(value: string): string {
  if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith('\'') && value.endsWith('\''))))
    return value.slice(1, -1)
  return value
}
