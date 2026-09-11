import type { ArtifactGroup, ArtifactOptions } from '../../type'
import fs from 'node:fs'
import path from 'node:path'

const TEXT_EXTENSIONS = new Set(['.js', '.json', '.wxml', '.wxss', '.wxs'])

export interface ResolvedArtifactGroup {
  readonly id: string
  readonly paths: readonly string[]
  readonly subpackage: string
}

export interface ArtifactRelocationResult {
  readonly moved: number
  readonly filesRewritten: number
}

function normalizePath(value: string) {
  return value.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
}

function validateRelativePath(value: string, label: string) {
  const normalized = normalizePath(value)
  if (!normalized || normalized.split('/').includes('..')) {
    throw new Error(`[optimization] ${label} must be a relative path: ${value}`)
  }
  return normalized
}

export function normalizeArtifactGroups(options: ArtifactOptions | undefined): readonly ResolvedArtifactGroup[] {
  const groups = options?.groups ?? []
  const resolved: ResolvedArtifactGroup[] = []
  const seenPaths = new Set<string>()
  for (const group of groups) {
    if (!group?.id || !group.paths?.length) {
      throw new Error('[optimization] artifact group requires id and paths')
    }
    const paths = group.paths.map(value => validateRelativePath(value, 'artifact path'))
    for (const value of paths) {
      if (seenPaths.has(value)) {
        throw new Error(`[optimization] artifact path is configured more than once: ${value}`)
      }
      seenPaths.add(value)
    }
    resolved.push({
      id: group.id,
      paths,
      subpackage: validateRelativePath(group.subpackage ?? `pages-${group.id}`, 'artifact subpackage'),
    })
  }
  return resolved
}

function listFiles(root: string) {
  const files: string[] = []
  function visit(directory: string) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const filePath = path.join(directory, entry.name)
      if (entry.isDirectory())
        visit(filePath)
      else if (entry.isFile())
        files.push(filePath)
    }
  }
  visit(root)
  return files
}

function rewriteAbsoluteReferences(distDir: string, groups: readonly ResolvedArtifactGroup[]) {
  const replacements = groups
    .flatMap(group => group.paths.map(source => [`/${source}`, `/${group.subpackage}/${source}`] as const))
    .sort(([left], [right]) => right.length - left.length)
  let filesRewritten = 0
  for (const filePath of listFiles(distDir)) {
    if (!TEXT_EXTENSIONS.has(path.extname(filePath).toLowerCase()))
      continue
    const original = fs.readFileSync(filePath, 'utf8')
    let rewritten = original
    for (const [source, target] of replacements) {
      const pattern = new RegExp(`${source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=/|[?#"'])`, 'g')
      rewritten = rewritten.replace(pattern, target)
    }
    if (rewritten === original)
      continue
    fs.writeFileSync(filePath, rewritten)
    filesRewritten += 1
  }
  return filesRewritten
}

export function relocateArtifactGroups(distDir: string, groups: readonly ResolvedArtifactGroup[]): ArtifactRelocationResult {
  let moved = 0
  for (const group of groups) {
    for (const sourceRelativePath of group.paths) {
      const sourcePath = path.join(distDir, sourceRelativePath)
      if (!fs.existsSync(sourcePath))
        continue
      const targetPath = path.join(distDir, group.subpackage, sourceRelativePath)
      if (fs.existsSync(targetPath)) {
        throw new Error(`[optimization] artifact relocation target already exists: ${targetPath}`)
      }
      fs.mkdirSync(path.dirname(targetPath), { recursive: true })
      fs.renameSync(sourcePath, targetPath)
      moved += 1
    }
  }
  return {
    moved,
    filesRewritten: moved ? rewriteAbsoluteReferences(distDir, groups) : 0,
  }
}

export type { ArtifactGroup }
