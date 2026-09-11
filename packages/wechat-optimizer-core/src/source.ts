import { Buffer } from 'node:buffer'
import fs from 'node:fs'
import path from 'node:path'

export const defaultSourceExtensions = ['.vue', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.scss', '.sass', '.css'] as const
export const defaultMaxSourceFileSize = 512 * 1024

export interface SourceAccessOptions {
  root: string
  allowRead?: readonly string[]
  allowedExtensions?: readonly string[]
  maxFileSize?: number
}

export interface SourceLocation {
  path: string
  line?: number
  column?: number
}

export interface SourcePackageInfo {
  name?: string
  version?: string
  packageJson?: string
}

export interface ResolveSourceLocationOptions extends SourceAccessOptions {
  nodeId: string
}

export type SourceResolveResult
  = | { resolved: true, location: SourceLocation, package?: SourcePackageInfo }
    | { resolved: false, reason: 'virtual-module-unresolved' | 'outside-project-root' | 'not-found' | 'unsupported-path' }

export interface ReadSourceFileOptions extends SourceAccessOptions {
  path: string
  startLine?: number
  endLine?: number
}

export interface SourceFileContent {
  path: string
  content: string
  language: string
  lineCount: number
  size: number
  selectedRange?: { startLine: number, endLine: number }
}

export interface EditorOpenRequest {
  path: string
  line: number
  column: number
  mode: 'vscode' | 'system'
  command: string
  args: string[]
}

export function resolveSourceLocation(options: ResolveSourceLocationOptions): SourceResolveResult {
  const candidate = getNodeCandidate(options.nodeId)
  if (!candidate)
    return { resolved: false, reason: 'virtual-module-unresolved' }
  try {
    const filename = assertAllowedSourcePath({ ...options, path: candidate })
    if (!fs.existsSync(filename) || !fs.statSync(filename).isFile())
      return { resolved: false, reason: 'not-found' }
    const relativePath = toRelativePath(options.root, filename)
    return {
      resolved: true,
      location: { path: relativePath },
      package: resolvePackageInfo(options.root, relativePath),
    }
  }
  catch (error) {
    if (error instanceof SourceAccessError && error.code === 'OUTSIDE_PROJECT_ROOT')
      return { resolved: false, reason: 'outside-project-root' }
    return { resolved: false, reason: 'unsupported-path' }
  }
}

export function assertAllowedSourcePath(options: SourceAccessOptions & { path: string }): string {
  const root = fs.realpathSync(path.resolve(options.root))
  const candidate = path.resolve(root, options.path)
  if (!isInsideRoot(root, candidate)) {
    throw new SourceAccessError('OUTSIDE_PROJECT_ROOT', 'Requested source path is outside the authorized project root.')
  }
  const existingPath = fs.existsSync(candidate) ? fs.realpathSync(candidate) : candidate
  if (!isInsideRoot(root, existingPath)) {
    throw new SourceAccessError('OUTSIDE_PROJECT_ROOT', 'Requested source path is outside the authorized project root.')
  }
  const relativePath = toRelativePath(root, existingPath)
  if (!isAllowedPath(relativePath, options.allowRead)) {
    throw new SourceAccessError('READ_NOT_ALLOWED', `Requested source path is not allowed: ${relativePath}`)
  }
  if (!getAllowedExtensions(options).includes(path.extname(relativePath).toLowerCase())) {
    throw new SourceAccessError('UNSUPPORTED_EXTENSION', `Requested source extension is not allowed: ${relativePath}`)
  }
  return existingPath
}

export function readSourceFile(options: ReadSourceFileOptions): SourceFileContent {
  const filename = assertAllowedSourcePath(options)
  const stat = fs.statSync(filename)
  const maxFileSize = options.maxFileSize ?? defaultMaxSourceFileSize
  if (stat.size > maxFileSize) {
    throw new SourceAccessError('FILE_TOO_LARGE', `Requested source file exceeds ${maxFileSize} bytes.`, 413)
  }
  const lines = fs.readFileSync(filename, 'utf8').split(/\r?\n/)
  const lineCount = lines[lines.length - 1] === '' ? lines.length - 1 : lines.length
  const startLine = normalizeLine(options.startLine, 1, lineCount)
  const endLine = normalizeLine(options.endLine, lineCount, lineCount)
  const selectedRange = options.startLine || options.endLine
    ? {
        startLine: Math.min(startLine, endLine),
        endLine: Math.max(startLine, endLine),
      }
    : undefined
  return {
    path: toRelativePath(options.root, filename),
    content: selectedRange ? lines.slice(selectedRange.startLine - 1, selectedRange.endLine).join('\n') : lines.slice(0, lineCount).join('\n'),
    language: path.extname(filename).slice(1) || 'text',
    lineCount,
    size: stat.size,
    selectedRange,
  }
}

export function createEditorOpenRequest(options: SourceAccessOptions & SourceLocation & { mode?: 'preferred' | 'vscode' | 'system' }): EditorOpenRequest {
  const filename = assertAllowedSourcePath(options)
  const relativePath = toRelativePath(options.root, filename)
  const line = Math.max(1, Math.floor(options.line ?? 1))
  const column = Math.max(1, Math.floor(options.column ?? 1))
  const mode = options.mode === 'system' ? 'system' : 'vscode'
  return mode === 'vscode'
    ? { mode, path: relativePath, line, column, command: 'code', args: ['--goto', `${filename}:${line}:${column}`] }
    : { mode, path: relativePath, line, column, command: 'open', args: [filename] }
}

export class SourceAccessError extends Error {
  constructor(
    public readonly code: 'OUTSIDE_PROJECT_ROOT' | 'READ_NOT_ALLOWED' | 'UNSUPPORTED_EXTENSION' | 'FILE_TOO_LARGE',
    message: string,
    public readonly statusCode = 400,
  ) {
    super(message)
    this.name = 'SourceAccessError'
  }
}

function getNodeCandidate(nodeId: string): string | undefined {
  if (!nodeId || nodeId.startsWith('\0'))
    return undefined
  if (nodeId.startsWith('uniComponent://')) {
    const encoded = nodeId.slice('uniComponent://'.length)
    try {
      const decoded = Buffer.from(encoded, 'base64').toString('utf8')
      return decoded && !decoded.includes('\uFFFD') ? stripQuery(decoded) : undefined
    }
    catch {
      return undefined
    }
  }
  return stripQuery(nodeId)
}

function stripQuery(value: string): string {
  return value.split('?')[0] ?? value
}

function resolvePackageInfo(root: string, relativePath: string): SourcePackageInfo | undefined {
  const parts = relativePath.split('/')
  const nodeModulesIndex = parts.lastIndexOf('node_modules')
  if (nodeModulesIndex < 0)
    return undefined
  const packageSegments = parts.slice(nodeModulesIndex + 1)
  const packageName = packageSegments[0]?.startsWith('@') ? packageSegments.slice(0, 2).join('/') : packageSegments[0]
  if (!packageName)
    return undefined
  const packageJson = path.join('node_modules', packageName, 'package.json')
  try {
    const value = JSON.parse(fs.readFileSync(path.join(root, packageJson), 'utf8')) as Record<string, unknown>
    return { name: typeof value.name === 'string' ? value.name : packageName, version: typeof value.version === 'string' ? value.version : undefined, packageJson: packageJson.split(path.sep).join('/') }
  }
  catch {
    return { name: packageName }
  }
}

function isInsideRoot(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate)
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

function isAllowedPath(relativePath: string, allowRead: readonly string[] | undefined): boolean {
  const patterns = allowRead?.length ? allowRead : ['**/*']
  return patterns.some((pattern) => {
    const normalized = pattern.split('\\').join('/').replace(/^\.\//, '')
    if (normalized === '**/*' || normalized === '*')
      return true
    if (normalized.endsWith('/**'))
      return relativePath.startsWith(normalized.slice(0, -3))
    if (normalized.includes('*')) {
      const expression = new RegExp(`^${normalized.split('*').map(escapeRegExp).join('.*')}$`)
      return expression.test(relativePath)
    }
    return relativePath === normalized
  })
}

function getAllowedExtensions(options: SourceAccessOptions): readonly string[] {
  return options.allowedExtensions ?? defaultSourceExtensions
}

function normalizeLine(value: number | undefined, fallback: number, maximum: number): number {
  const line = value == null ? fallback : Math.floor(value)
  return Math.max(1, Math.min(Math.max(maximum, 1), line))
}

function toRelativePath(root: string, filename: string): string {
  const resolvedRoot = path.resolve(root)
  const canonicalRoot = fs.existsSync(resolvedRoot) ? fs.realpathSync(resolvedRoot) : resolvedRoot
  return path.relative(canonicalRoot, filename).split(path.sep).join('/')
}

function escapeRegExp(value: string): string {
  return value.replace(/[|\\{}()[\]^$+?.]/g, '\\$&')
}
