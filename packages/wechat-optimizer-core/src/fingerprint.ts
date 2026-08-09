import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export interface FingerprintFile {
  path: string
  content?: string
}

export interface ProjectFingerprintInput {
  projectRoot: string
  files: readonly (string | FingerprintFile)[]
  adapterId: string
  adapterVersion: string
  commandArguments: readonly unknown[]
  environment?: Readonly<Record<string, unknown>>
  toolchain?: Readonly<Record<string, unknown>>
  privateKey?: string | FingerprintFile
}

export interface ProjectFingerprint {
  version: 1
  hash: string
  projectRoot: string
  files: readonly string[]
  fileDigests: Readonly<Record<string, string>>
  adapterId: string
  adapterVersion: string
  commandArguments: readonly unknown[]
  environmentSummary: Readonly<Record<string, string>>
  toolchain: Readonly<Record<string, unknown>>
  secretDigests: Readonly<Record<string, string>>
}

const EXCLUDED_SEGMENTS = new Set(['.cache', '.temp', '.tmp', 'cache', 'dist', 'tmp', 'temp'])
const SENSITIVE_KEY = /token|password|passwd|secret|private.?key|api.?key|credential|authorization/i

export function createProjectFingerprint(input: ProjectFingerprintInput): ProjectFingerprint {
  const projectRoot = path.resolve(input.projectRoot)
  const fileDigests: Record<string, string> = {}
  for (const entry of input.files) {
    const file = typeof entry === 'string' ? { path: entry } : entry
    const relativePath = normalizeRelativePath(projectRoot, file.path)
    if (!relativePath || isExcludedPath(relativePath))
      continue
    const content = file.content ?? readFileContent(projectRoot, relativePath)
    fileDigests[relativePath] = digest(content)
  }

  const secretDigests: Record<string, string> = {}
  for (const [key, value] of Object.entries(input.environment ?? {})) {
    if (SENSITIVE_KEY.test(key))
      secretDigests[key] = digestValue(value)
  }
  if (input.privateKey) {
    const privateKey = typeof input.privateKey === 'string' ? { path: input.privateKey } : input.privateKey
    const relativePath = normalizeRelativePath(projectRoot, privateKey.path)
    if (relativePath && !isExcludedPath(relativePath))
      secretDigests.privateKey = digest(privateKey.content ?? readFileContent(projectRoot, relativePath))
  }

  const environmentSummary = Object.fromEntries(
    Object.entries(input.environment ?? {}).sort(([left], [right]) => left.localeCompare(right)).map(([key, value]) => [key, digestValue(value)]),
  )
  const fingerprint = {
    version: 1 as const,
    projectRoot,
    files: Object.keys(fileDigests).sort(),
    fileDigests: sortRecord(fileDigests),
    adapterId: input.adapterId,
    adapterVersion: input.adapterVersion,
    commandArguments: sanitizeCommandArguments(input.commandArguments),
    environmentSummary,
    toolchain: sanitizeUnknown(input.toolchain ?? {}) as Readonly<Record<string, unknown>>,
    secretDigests: sortRecord(secretDigests),
  }
  return { ...fingerprint, hash: digest(stableStringify(fingerprint)) }
}

function normalizeRelativePath(projectRoot: string, filename: string): string | undefined {
  const absolute = path.resolve(projectRoot, filename)
  const relativePath = path.relative(projectRoot, absolute).replaceAll(path.sep, '/')
  if (!relativePath || relativePath.startsWith('../') || relativePath === '..')
    return undefined
  return relativePath
}

function isExcludedPath(filename: string): boolean {
  const segments = filename.split('/').filter(Boolean)
  return segments.some(segment => EXCLUDED_SEGMENTS.has(segment))
    || (segments.includes('node_modules') && segments.includes('.cache'))
    || segments.some(segment => /^(?:analysis-report|temporary-report|reports?)$/i.test(segment))
}

function readFileContent(projectRoot: string, relativePath: string): string {
  const filename = path.join(projectRoot, relativePath)
  try {
    return fs.readFileSync(filename, 'utf8')
  }
  catch {
    return '[missing-file]'
  }
}

function digest(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function sortRecord(record: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(Object.entries(record).sort(([left], [right]) => left.localeCompare(right)))
}

function sanitizeCommandArguments(argumentsList: readonly unknown[]): unknown[] {
  return argumentsList.map(argument => sanitizeUnknown(argument))
}

function sanitizeUnknown(value: unknown, key?: string, ancestors = new WeakSet<object>()): unknown {
  if (key && SENSITIVE_KEY.test(key))
    return digestValue(value)
  if (value === undefined)
    return '[undefined]'
  if (typeof value === 'string')
    return digestValue(value)
  if (value === null || typeof value === 'boolean' || typeof value === 'number')
    return value
  if (typeof value === 'bigint')
    return `[bigint:${digest(value.toString())}]`
  if (typeof value === 'function')
    return '[function]'
  if (typeof value === 'symbol')
    return `[symbol:${digestValue(String(value))}]`
  if (typeof value === 'object') {
    if (ancestors.has(value))
      throw new TypeError('Circular fingerprint metadata is not supported')
    ancestors.add(value)
    try {
      if (Array.isArray(value))
        return value.map(item => sanitizeUnknown(item, undefined, ancestors))
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([entryKey, entryValue]) => [entryKey, sanitizeUnknown(entryValue, entryKey, ancestors)]),
      )
    }
    finally {
      ancestors.delete(value)
    }
  }
  return `[${typeof value}]`
}

function digestValue(value: unknown): string {
  return digest(typeof value === 'string' ? value : stableStringify(value))
}

function stableStringify(value: unknown, ancestors = new WeakSet<object>()): string {
  if (value && typeof value === 'object') {
    if (ancestors.has(value))
      throw new TypeError('Circular fingerprint metadata is not supported')
    ancestors.add(value)
    try {
      if (Array.isArray(value))
        return `[${value.map(item => stableStringify(item, ancestors)).join(',')}]`
      const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) => left.localeCompare(right))
      return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item, ancestors)}`).join(',')}}`
    }
    finally {
      ancestors.delete(value)
    }
  }
  if (value === undefined)
    return '[undefined]'
  if (typeof value === 'bigint')
    return `[bigint:${digest(value.toString())}]`
  if (typeof value === 'function')
    return '[function]'
  if (typeof value === 'symbol')
    return `[symbol:${digest(String(value))}]`
  return JSON.stringify(value)
}
