import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export type ArtifactDependencyScope = 'main' | 'subpackage' | 'node-modules' | 'external'
export type ArtifactDependencyReferenceType = 'require' | 'dynamic-import' | 'using-component' | 'template-import' | 'template-include' | 'style-import' | 'wxs-import' | 'plugin-reference' | 'external-reference'

export interface ArtifactDependencyNode {
  readonly id: string
  readonly scope: ArtifactDependencyScope
  readonly subpackageRoot?: string
  readonly independent?: boolean
  readonly nodeModulePackage?: string
  readonly extension: string
}

export interface ArtifactDependencyLink {
  readonly source: string
  readonly target: string
  readonly type: 'static' | 'dynamic'
  readonly referenceType: ArtifactDependencyReferenceType
  readonly request: string
}

export interface ArtifactDependencyDiagnostic {
  readonly type: 'missing-relative-reference' | 'cross-subpackage-sync-reference' | 'dynamic-relative-reference' | 'unsupported-reference'
  readonly source: string
  readonly request: string
  readonly target?: string
  readonly referenceType: ArtifactDependencyReferenceType
  readonly message: string
  readonly reason: 'target-not-found' | 'dynamic-reference' | 'cross-package-sync' | 'unsupported-scheme'
}

export interface ArtifactDependencyGraphSnapshot {
  readonly schemaVersion: 1
  readonly stage: 'final'
  readonly nodes: ArtifactDependencyNode[]
  readonly links: ArtifactDependencyLink[]
  readonly diagnostics: ArtifactDependencyDiagnostic[]
  readonly packagePaths: Record<string, string>
  readonly dependencies: Record<string, string[]>
  readonly fingerprint: string
}

export interface ArtifactDependencyGraph {
  readonly packagePaths: ReadonlyMap<string, string>
  readonly dependencies: ReadonlyMap<string, ReadonlySet<string>>
}

interface ArtifactFile {
  absolutePath: string
  relativePath: string
  node: ArtifactDependencyNode
}

function collectFiles(dir: string, extensions: ReadonlySet<string>): string[] {
  if (!fs.existsSync(dir)) {
    return []
  }

  const files: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...collectFiles(entryPath, extensions))
    }
    else if (extensions.has(path.extname(entry.name))) {
      files.push(entryPath)
    }
  }
  return files
}

function findPackagePaths(distDir: string) {
  const nodeModulesDir = path.join(distDir, 'node-modules')
  const packagePaths = new Map<string, string>()
  if (!fs.existsSync(nodeModulesDir)) {
    return packagePaths
  }

  for (const entry of fs.readdirSync(nodeModulesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue
    }
    const entryPath = path.join(nodeModulesDir, entry.name)
    if (!entry.name.startsWith('@')) {
      packagePaths.set(entry.name, entryPath)
      continue
    }
    for (const packageEntry of fs.readdirSync(entryPath, { withFileTypes: true })) {
      if (packageEntry.isDirectory()) {
        packagePaths.set(`${entry.name}/${packageEntry.name}`, path.join(entryPath, packageEntry.name))
      }
    }
  }
  return packagePaths
}

function toPosix(value: string) {
  return value.replace(/\\/g, '/')
}

function readSubpackageRoots(distDir: string) {
  const appJsonPath = path.join(distDir, 'app.json')
  if (!fs.existsSync(appJsonPath)) {
    return new Map<string, boolean>()
  }

  try {
    const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8')) as {
      subPackages?: Array<{ root?: unknown, independent?: unknown }>
      subpackages?: Array<{ root?: unknown, independent?: unknown }>
    }
    const subPackages = Array.isArray(appJson.subPackages)
      ? appJson.subPackages
      : Array.isArray(appJson.subpackages) ? appJson.subpackages : []
    return new Map(subPackages
      .flatMap((item) => {
        const root = typeof item.root === 'string' ? toPosix(item.root).replace(/^\/+|\/+$/g, '') : ''
        return root ? [[root, item.independent === true] as const] : []
      }))
  }
  catch {
    return new Map<string, boolean>()
  }
}

function getNodeModuleInfo(relativePath: string) {
  const segments = relativePath.split('/').filter(Boolean)
  const markerIndex = segments.indexOf('node-modules')
  if (markerIndex === -1) {
    return undefined
  }

  const packageSegments = segments.slice(markerIndex + 1)
  if (!packageSegments.length) {
    return undefined
  }
  const packageName = packageSegments[0].startsWith('@')
    ? packageSegments.slice(0, 2).join('/')
    : packageSegments[0]
  return {
    packageName,
    subpackageRoot: markerIndex > 0 ? segments.slice(0, markerIndex).join('/') : undefined,
  }
}

/**
 * 解析文件归属的分包 root。
 *
 * 分包 root 可能是多级路径（如 `xiaoe-decoration/packages/basic`），因此必须按
 * 完整路径前缀匹配，并对嵌套/重叠 root 取最长匹配；只取路径第一段会得到
 * `xiaoe-decoration`，匹配不到完整 root，从而把分包内文件误判为主包。
 */
function resolveSubpackageRoot(relativePath: string, subpackageRoots: ReadonlyMap<string, boolean>) {
  let matched: string | undefined
  for (const root of subpackageRoots.keys()) {
    if (!root) {
      continue
    }
    if (relativePath === root || relativePath.startsWith(`${root}/`)) {
      if (matched === undefined || root.length > matched.length) {
        matched = root
      }
    }
  }
  return matched
}

function classifyArtifactFile(relativePath: string, subpackageRoots: ReadonlyMap<string, boolean>): ArtifactDependencyNode {
  const nodeModuleInfo = getNodeModuleInfo(relativePath)
  if (nodeModuleInfo) {
    return {
      id: relativePath,
      scope: 'node-modules',
      subpackageRoot: nodeModuleInfo.subpackageRoot,
      nodeModulePackage: nodeModuleInfo.packageName,
      extension: path.posix.extname(relativePath),
    }
  }

  const subpackageRoot = resolveSubpackageRoot(relativePath, subpackageRoots)
  return {
    id: relativePath,
    scope: subpackageRoot ? 'subpackage' : 'main',
    subpackageRoot,
    independent: subpackageRoot ? subpackageRoots.get(subpackageRoot) : undefined,
    extension: path.posix.extname(relativePath),
  }
}

function collectArtifactFiles(distDir: string, subpackageRoots: ReadonlyMap<string, boolean>) {
  const files: ArtifactFile[] = []
  for (const absolutePath of collectFiles(distDir, new Set(['.js', '.json', '.wxml', '.wxss', '.wxs']))) {
    const relativePath = toPosix(path.relative(distDir, absolutePath))
    files.push({
      absolutePath,
      relativePath,
      node: classifyArtifactFile(relativePath, subpackageRoots),
    })
  }
  return files
}

function resolveArtifactFile(distDir: string, filePath: string, filesByPath: ReadonlyMap<string, ArtifactFile>, request: string) {
  const cleanRequest = request.split(/[?#]/)[0]
  const basePath = path.normalize(cleanRequest.startsWith('/')
    ? path.resolve(distDir, `.${cleanRequest}`)
    : path.resolve(path.dirname(filePath), cleanRequest))
  const candidates = [
    basePath,
    `${basePath}.js`,
    `${basePath}.json`,
    `${basePath}.wxml`,
    `${basePath}.wxss`,
    path.join(basePath, 'index.js'),
    path.join(basePath, 'index.json'),
    path.join(basePath, 'index.wxml'),
    path.join(basePath, 'index.wxss'),
  ]
  return candidates
    .map(candidate => filesByPath.get(candidate))
    .find((file): file is ArtifactFile => !!file)
}

function addArtifactReference(
  sourceFile: ArtifactFile,
  request: string,
  type: 'static' | 'dynamic',
  referenceType: ArtifactDependencyReferenceType,
  filesByPath: ReadonlyMap<string, ArtifactFile>,
  links: ArtifactDependencyLink[],
  diagnostics: ArtifactDependencyDiagnostic[],
  nodes: ArtifactDependencyNode[],
  distDir: string,
) {
  if (request.startsWith('plugin://') || request.startsWith('ext://')) {
    const externalId = `external:${request}`
    if (!nodes.some(node => node.id === externalId))
      nodes.push({ id: externalId, scope: 'external', extension: '' })
    links.push({ source: sourceFile.relativePath, target: externalId, type, referenceType: request.startsWith('plugin://') ? 'plugin-reference' : 'external-reference', request })
    return
  }
  if (!request.startsWith('.') && !request.startsWith('/')) {
    diagnostics.push({ type: 'unsupported-reference', source: sourceFile.relativePath, request, referenceType, message: `无法解析引用 ${request}：仅支持产物相对路径或外部 scheme`, reason: 'unsupported-scheme' })
    return
  }

  const targetFile = resolveArtifactFile(distDir, sourceFile.absolutePath, filesByPath, request)
  if (!targetFile) {
    diagnostics.push({
      type: type === 'dynamic' ? 'dynamic-relative-reference' : 'missing-relative-reference',
      source: sourceFile.relativePath,
      request,
      referenceType,
      message: `无法解析相对引用 ${request}`,
      reason: type === 'dynamic' ? 'dynamic-reference' : 'target-not-found',
    })
    return
  }

  links.push({
    source: sourceFile.relativePath,
    target: targetFile.relativePath,
    type,
    referenceType,
    request,
  })

  const sourceSubpackage = sourceFile.node.subpackageRoot
  const targetSubpackage = targetFile.node.subpackageRoot
  const sourceIndependent = sourceFile.node.independent === true
  const isForbiddenCrossSubpackageReference = !sourceSubpackage
    ? !!targetSubpackage
    : !!targetSubpackage && sourceSubpackage !== targetSubpackage
  const isForbiddenIndependentMainReference = sourceIndependent && !targetSubpackage && targetFile.node.scope === 'main'
  if (type === 'static' && (isForbiddenCrossSubpackageReference || isForbiddenIndependentMainReference)) {
    diagnostics.push({
      type: 'cross-subpackage-sync-reference',
      source: sourceFile.relativePath,
      request,
      target: targetFile.relativePath,
      referenceType,
      message: `同步引用跨越分包边界：${sourceFile.relativePath} -> ${targetFile.relativePath}`,
      reason: 'cross-package-sync',
    })
  }
}

function collectStaticReferences(file: ArtifactFile) {
  const content = fs.readFileSync(file.absolutePath, 'utf8')
  const references: Array<{
    request: string
    type: 'static' | 'dynamic'
    referenceType: ArtifactDependencyReferenceType
  }> = []

  if (file.node.extension === '.js') {
    for (const match of content.matchAll(/require\(\s*(['"])([^'"]+)\1\s*\)/g)) {
      references.push({ request: match[2], type: 'static', referenceType: 'require' })
    }
    for (const match of content.matchAll(/(?:import|require)\(\s*(?!['"])(\S[^)]*)\)/g)) {
      references.push({ request: match[1].trim(), type: 'dynamic', referenceType: 'dynamic-import' })
    }
    for (const match of content.matchAll(/import\(\s*(['"])([^'"]+)\1\s*\)/g)) {
      references.push({ request: match[2], type: 'dynamic', referenceType: 'dynamic-import' })
    }
  }

  if (file.node.extension === '.json') {
    try {
      const parsed = JSON.parse(content) as { usingComponents?: Record<string, unknown> }
      for (const request of Object.values(parsed.usingComponents ?? {})) {
        if (typeof request === 'string') {
          references.push({ request, type: 'static', referenceType: 'using-component' })
        }
      }
    }
    catch {
      // Ignore non-JSON artifacts emitted with a .json suffix.
    }
  }

  if (file.node.extension === '.wxml') {
    for (const match of content.matchAll(/<(import|include)\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']/g)) {
      references.push({ request: match[2], type: 'static', referenceType: match[1] === 'include' ? 'template-include' : 'template-import' })
    }
  }

  if (file.node.extension === '.wxss') {
    for (const match of content.matchAll(/@import\s+["']([^"']+)["']/g)) {
      references.push({ request: match[1], type: 'static', referenceType: 'style-import' })
    }
  }

  if (file.node.extension === '.wxs') {
    for (const match of content.matchAll(/require\(\s*(['"])([^'"]+)\1\s*\)/g)) {
      references.push({ request: match[2], type: 'static', referenceType: 'wxs-import' })
    }
  }

  return references
}

export function buildArtifactDependencyGraphSnapshot(distDir: string): ArtifactDependencyGraphSnapshot {
  const subpackageRoots = readSubpackageRoots(distDir)
  const files = collectArtifactFiles(distDir, subpackageRoots)
  const nodes = files.map(file => file.node)
  const filesByPath = new Map(files.map(file => [path.normalize(file.absolutePath), file]))
  const links: ArtifactDependencyLink[] = []
  const diagnostics: ArtifactDependencyDiagnostic[] = []

  for (const file of files) {
    for (const reference of collectStaticReferences(file)) {
      addArtifactReference(file, reference.request, reference.type, reference.referenceType, filesByPath, links, diagnostics, nodes, distDir)
    }
  }

  const packagePaths = findPackagePaths(distDir)
  const packageGraph = buildNodeModulesArtifactDependencyGraph(distDir)
  const sortedNodes = [...nodes].sort((left, right) => left.id.localeCompare(right.id))
  const sortedLinks = [...new Map(links.map(link => [`${link.type}:${link.referenceType}:${link.source}->${link.target}:${link.request}`, link])).values()]
    .sort((left, right) => `${left.source}\0${left.target}\0${left.referenceType}\0${left.request}`.localeCompare(`${right.source}\0${right.target}\0${right.referenceType}\0${right.request}`))
  const sortedDiagnostics = [...diagnostics].sort((left, right) => `${left.source}\0${left.request}\0${left.type}`.localeCompare(`${right.source}\0${right.request}\0${right.type}`))
  const fingerprint = createHash('sha256').update(JSON.stringify({ nodes: sortedNodes, links: sortedLinks, diagnostics: sortedDiagnostics })).digest('hex')
  return {
    schemaVersion: 1,
    stage: 'final',
    nodes: sortedNodes,
    links: sortedLinks,
    diagnostics: sortedDiagnostics,
    packagePaths: Object.fromEntries([...packagePaths.entries()].map(([name, packagePath]) => [name, toPosix(path.relative(distDir, packagePath))])),
    dependencies: Object.fromEntries([...packageGraph.dependencies.entries()].map(([name, dependencies]) => [name, [...dependencies]])),
    fingerprint,
  }
}

function resolvePackageByPath(packagePaths: ReadonlyMap<string, string>, filePath: string) {
  const matches = [...packagePaths.entries()]
    .filter(([, packagePath]) => filePath === packagePath || filePath.startsWith(`${packagePath}${path.sep}`))
    .sort(([, left], [, right]) => right.length - left.length)
  return matches[0]?.[0]
}

function addRelativeRequestDependency(
  dependencies: Set<string>,
  packageName: string,
  packagePaths: ReadonlyMap<string, string>,
  filePath: string,
  request: string,
) {
  if (!request.startsWith('.')) {
    return
  }
  const dependency = resolvePackageByPath(packagePaths, path.resolve(path.dirname(filePath), request))
  if (dependency && dependency !== packageName) {
    dependencies.add(dependency)
  }
}

function findJsonComponentRequests(filePath: string) {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as { usingComponents?: Record<string, unknown> }
    return Object.values(parsed.usingComponents ?? []).filter((value): value is string => typeof value === 'string')
  }
  catch {
    return []
  }
}

export function buildNodeModulesArtifactDependencyGraph(distDir: string): ArtifactDependencyGraph {
  const packagePaths = findPackagePaths(distDir)
  const dependencies = new Map<string, ReadonlySet<string>>()

  for (const [packageName, packagePath] of packagePaths) {
    const packageDependencies = new Set<string>()
    for (const filePath of collectFiles(packagePath, new Set(['.js', '.json']))) {
      const content = fs.readFileSync(filePath, 'utf8')
      for (const match of content.matchAll(/require\((['"])(\.{1,2}\/[^'"]+)\1\)/g)) {
        addRelativeRequestDependency(packageDependencies, packageName, packagePaths, filePath, match[2])
      }
      if (filePath.endsWith('.json')) {
        for (const request of findJsonComponentRequests(filePath)) {
          addRelativeRequestDependency(packageDependencies, packageName, packagePaths, filePath, request)
        }
      }
    }
    dependencies.set(packageName, packageDependencies)
  }

  return { packagePaths, dependencies }
}

export function resolveArtifactDependencyClosure(graph: ArtifactDependencyGraph, packageNames: readonly string[]) {
  const resolved = new Set<string>()
  const pending = [...packageNames]
  while (pending.length > 0) {
    const packageName = pending.shift()!
    if (resolved.has(packageName)) {
      continue
    }
    resolved.add(packageName)
    for (const dependency of graph.dependencies.get(packageName) ?? []) {
      if (!resolved.has(dependency)) {
        pending.push(dependency)
      }
    }
  }
  return resolved
}
