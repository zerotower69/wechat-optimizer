import type { MainCopyPolicy, MoveDependencyMode } from '../../type'
import fs from 'node:fs'
import path from 'node:path'
import { buildNodeModulesArtifactDependencyGraph, resolveArtifactDependencyClosure } from './artifact-dependency-graph'

export interface NodeModulesRelocationPlan {
  packageName: string
  subpackages: readonly string[]
  dependencies?: MoveDependencyMode
  mainCopy?: MainCopyPolicy
}

export interface NodeModulesRelocationOptions {
  distDir: string
  plans: readonly NodeModulesRelocationPlan[]
  log?: (message: string) => void
}

export interface NodeModulesRelocationResult {
  moved: number
  removed: number
  skipped: number
}

interface ExpandedNodeModulesRelocationPlan {
  packageName: string
  subpackages: Set<string>
  mainCopy: MainCopyPolicy
}

interface RelocationMove {
  packageName: string
  subpackage: string
  sourcePath: string
  targetPath: string
}

function toPosix(value: string) {
  return value.replace(/\\/g, '/')
}

function collectFiles(dir: string, extensions?: ReadonlySet<string>): string[] {
  if (!fs.existsSync(dir)) {
    return []
  }

  const files: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...collectFiles(entryPath, extensions))
    }
    else if (!extensions || extensions.has(path.extname(entry.name))) {
      files.push(entryPath)
    }
  }
  return files
}

/** 使用 Node 14 可用的文件 API 递归复制目录，避免依赖 Node 16 才提供的 fs.cpSync。 */
function copyDirectory(sourceDir: string, targetDir: string): void {
  fs.mkdirSync(targetDir, { recursive: true })
  for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
    const sourcePath = path.join(sourceDir, entry.name)
    const targetPath = path.join(targetDir, entry.name)
    if (entry.isDirectory()) {
      copyDirectory(sourcePath, targetPath)
    }
    else {
      fs.copyFileSync(sourcePath, targetPath)
    }
  }
}

function normalizePackageName(packageName: string) {
  const segments = packageName.split('/').filter(Boolean)
  if (!segments.length || segments.some(segment => segment === '.' || segment === '..')) {
    return undefined
  }
  if (segments[0].startsWith('@') && segments.length !== 2) {
    return undefined
  }
  if (!segments[0].startsWith('@') && segments.length !== 1) {
    return undefined
  }
  return segments.join('/')
}

function packagePath(distDir: string, packageName: string) {
  return path.join(distDir, 'node-modules', ...packageName.split('/'))
}

function targetPackagePath(distDir: string, subpackage: string, packageName: string) {
  return path.join(distDir, subpackage, 'node-modules', ...packageName.split('/'))
}

function normalizeSubpackage(value: string) {
  const normalized = toPosix(path.posix.normalize(value)).replace(/^\/+|\/+$/g, '')
  if (!normalized || normalized === '.' || normalized.startsWith('../') || path.posix.isAbsolute(normalized)) {
    return undefined
  }
  return normalized
}

function ensureRelativePath(value: string) {
  const normalized = toPosix(value)
  return normalized.startsWith('.') ? normalized : `./${normalized}`
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function isWithin(parentPath: string, childPath: string) {
  const relativePath = path.relative(parentPath, childPath)
  return relativePath === '' || (!relativePath.startsWith(`..${path.sep}`) && relativePath !== '..' && !path.isAbsolute(relativePath))
}

function getNodeModulesPackageForPath(distDir: string, filePath: string) {
  const nodeModulesDir = path.join(distDir, 'node-modules')
  if (!isWithin(nodeModulesDir, filePath)) {
    return undefined
  }
  const segments = path.relative(nodeModulesDir, filePath).split(path.sep).filter(Boolean)
  if (segments[0]?.startsWith('@') && segments[1]) {
    return `${segments[0]}/${segments[1]}`
  }
  return segments[0]
}

function resolveRelocatedTarget(
  distDir: string,
  subpackage: string,
  sourceTarget: string,
  targetPackages: ReadonlyMap<string, string>,
) {
  const packageName = getNodeModulesPackageForPath(distDir, sourceTarget)
  const targetPackage = packageName && targetPackages.get(packageName)
  if (!packageName || !targetPackage) {
    return sourceTarget
  }
  const sourcePackage = packagePath(distDir, packageName)
  return path.join(targetPackage, path.relative(sourcePackage, sourceTarget))
}

function rewritePackageReferences(filePath: string, packageName: string, targetPath: string) {
  const content = fs.readFileSync(filePath, 'utf8')
  const marker = `node-modules/${packageName}`
  const pattern = new RegExp(`(["'])(?:/|(?:\\.\\.?/)*)${escapeRegExp(marker)}((?:/[^"'\\s)]*)?)\\1`, 'g')
  const updated = content.replace(pattern, (_match, quote, suffix = '') => {
    const target = path.join(targetPath, suffix.replace(/^\//, ''))
    const request = ensureRelativePath(path.relative(path.dirname(filePath), target))
    return `${quote}${request}${quote}`
  })

  if (updated !== content) {
    fs.writeFileSync(filePath, updated, 'utf8')
    return true
  }
  return false
}

function rewriteMovedPackageRequires(move: RelocationMove, distDir: string, targetPackages: ReadonlyMap<string, string>) {
  let changed = false
  for (const filePath of collectFiles(move.targetPath, new Set(['.js']))) {
    const relativeFilePath = path.relative(move.targetPath, filePath)
    const sourceFilePath = path.join(move.sourcePath, relativeFilePath)
    const content = fs.readFileSync(filePath, 'utf8')
    const updated = content.replace(/require\((['"])(\.{1,2}\/[^'"]+)\1\)/g, (match, quote, request) => {
      const sourceTarget = path.resolve(path.dirname(sourceFilePath), request)
      if (!isWithin(distDir, sourceTarget) || isWithin(move.sourcePath, sourceTarget)) {
        return match
      }
      const relocatedTarget = resolveRelocatedTarget(distDir, move.subpackage, sourceTarget, targetPackages)
      const targetRequest = ensureRelativePath(path.relative(path.dirname(filePath), relocatedTarget))
      return `require(${quote}${targetRequest}${quote})`
    })
    if (updated !== content) {
      fs.writeFileSync(filePath, updated, 'utf8')
      changed = true
    }
  }
  return changed
}

function rewriteMovedPackageJsonReferences(move: RelocationMove, distDir: string, targetPackages: ReadonlyMap<string, string>) {
  let changed = false
  for (const filePath of collectFiles(move.targetPath, new Set(['.json']))) {
    const relativeFilePath = path.relative(move.targetPath, filePath)
    const sourceFilePath = path.join(move.sourcePath, relativeFilePath)
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as { usingComponents?: Record<string, unknown> }
      const usingComponents = parsed.usingComponents
      if (!usingComponents) {
        continue
      }

      let updated = false
      for (const [key, value] of Object.entries(usingComponents)) {
        if (typeof value !== 'string' || !value.startsWith('.')) {
          continue
        }
        const sourceTarget = path.resolve(path.dirname(sourceFilePath), value)
        if (!isWithin(distDir, sourceTarget) || isWithin(move.sourcePath, sourceTarget)) {
          continue
        }
        const relocatedTarget = resolveRelocatedTarget(distDir, move.subpackage, sourceTarget, targetPackages)
        const targetRequest = ensureRelativePath(path.relative(path.dirname(filePath), relocatedTarget))
        if (targetRequest !== value) {
          usingComponents[key] = targetRequest
          updated = true
        }
      }
      if (updated) {
        fs.writeFileSync(filePath, JSON.stringify(parsed, null, 2), 'utf8')
        changed = true
      }
    }
    catch {
      // Ignore non-JSON artifacts emitted with a .json suffix.
    }
  }
  return changed
}

function hasMainPackageReference(distDir: string, packageName: string, targetSubpackages: ReadonlySet<string>) {
  const marker = `node-modules/${packageName}`
  const files = collectFiles(distDir).filter((filePath) => {
    const relativePath = toPosix(path.relative(distDir, filePath))
    if (relativePath.includes('/node-modules/') || relativePath.startsWith('node-modules/')) {
      return false
    }
    // 嵌套分包 root（如 xiaoe-decoration/packages/basic）必须按完整路径前缀匹配：
    // 只取第一段会得到 xiaoe-decoration，无法匹配完整 root，从而把目标分包内部的
    // 引用误判为「主包仍引用」，导致 removeIfUnused 跳过主包副本清理。
    const inTargetSubpackage = [...targetSubpackages].some(
      subpackage => relativePath === subpackage || relativePath.startsWith(`${subpackage}/`),
    )
    return !inTargetSubpackage
  })

  return files.some(filePath => fs.readFileSync(filePath, 'utf8').includes(marker))
}

function mergeMainCopy(current: MainCopyPolicy, next: MainCopyPolicy) {
  if (current !== 'removeIfUnused' && next !== 'removeIfUnused' && current !== next) {
    throw new Error(`[optimization] conflicting mainCopy policies: ${current} and ${next}`)
  }
  return next === 'removeIfUnused' ? current : next
}

/**
 * 回收删除包后空置的上级目录（如作用域目录 `@scope/`）。
 *
 * `removeIfUnused` 只删除包目录本身（如 `node-modules/@scope/pkg`），作用域目录会被
 * 留下成为空壳。这里自下而上回收空目录：只删空目录，遇到非空目录立即停止，且不会
 * 越过 `node-modules` 边界。
 */
function pruneEmptyPackageParents(distDir: string, packageName: string) {
  const segments = packageName.split('/').filter(Boolean)
  for (let depth = segments.length - 1; depth >= 1; depth--) {
    const parentDir = path.join(distDir, 'node-modules', ...segments.slice(0, depth))
    if (!fs.existsSync(parentDir) || fs.readdirSync(parentDir).length > 0) {
      break
    }
    fs.rmdirSync(parentDir)
  }
}

function expandRelocationPlans(distDir: string, plans: readonly NodeModulesRelocationPlan[]) {
  const needsDependencyClosure = plans.some(plan => plan.dependencies === 'static')
  const artifactGraph = needsDependencyClosure ? buildNodeModulesArtifactDependencyGraph(distDir) : undefined
  const expanded = new Map<string, ExpandedNodeModulesRelocationPlan>()

  for (const plan of plans) {
    const rootPackageName = normalizePackageName(plan.packageName)
    const subpackages = [...new Set(plan.subpackages.map(normalizeSubpackage).filter((item): item is string => !!item))]
    if (!rootPackageName || subpackages.length === 0) {
      continue
    }

    const packageNames = plan.dependencies === 'static' && artifactGraph
      ? resolveArtifactDependencyClosure(artifactGraph, [rootPackageName])
      : new Set([rootPackageName])
    for (const packageName of packageNames) {
      const current = expanded.get(packageName)
      const mainCopy = mergeMainCopy(current?.mainCopy ?? 'removeIfUnused', plan.mainCopy ?? 'removeIfUnused')
      const targets = current?.subpackages ?? new Set<string>()
      subpackages.forEach(subpackage => targets.add(subpackage))
      expanded.set(packageName, { packageName, subpackages: targets, mainCopy })
    }
  }

  return [...expanded.values()]
}

/**
 * 主包存留判定：从「不属于任何计划包」的产物文件出发，沿 require / import /
 * usingComponents 的相对与绝对引用做传递闭包。落进计划包主目录的引用会把该包
 * 标记为保留（被保留包自身的引用继续向外扩散）。
 *
 * 背景：removeIfUnused 原先只按「node-modules/<pkg>」字面标记扫描，且跳过
 * node-modules 内的文件，导致 ../sdk/index.js 这类相对引用漏判——主副本被删、
 * 存留产物运行时 require 悬空。已搬移包的副本引用在此之前已重写为分包内路径，
 * 不会误保留。
 */
function collectReferenceRequests(filePath: string, content: string): string[] {
  const requests: string[] = []
  // 相对引用：require('../x') / import './y' / usingComponents: "../z"
  for (const match of content.matchAll(/(['"])(\.{0,2}\/[^'"]+)\1/g))
    requests.push(match[2])
  // 绝对引用：uni 产物的 /node-modules/... 形态
  for (const match of content.matchAll(/(['"])\/([^'"]+)\1/g))
    requests.push(`/${match[2]}`)
  return requests
}

function resolveMainPackageOfReference(distDir: string, filePath: string, request: string): string | undefined {
  const target = request.startsWith('/')
    ? path.join(distDir, request)
    : path.resolve(path.dirname(filePath), request)
  if (!isWithin(distDir, target)) {
    return undefined
  }
  const packageName = getNodeModulesPackageForPath(distDir, target)
  if (!packageName) {
    return undefined
  }
  return isWithin(packagePath(distDir, packageName), target) ? packageName : undefined
}

function computeRetainedMainPackages(distDir: string, plans: readonly NodeModulesRelocationPlan[]): Set<string> {
  const planPackages = new Set(plans
    .map(plan => normalizePackageName(plan.packageName))
    .filter((name): name is string => !!name))
  const retained = new Set<string>()
  const visited = new Set<string>()
  const queue: string[] = []

  for (const file of collectFiles(distDir, new Set(['.js', '.json']))) {
    const owner = getNodeModulesPackageForPath(distDir, file)
    // 计划包自身文件不作为起点：只有当包被判定保留后，其文件才加入传播队列
    if (owner && planPackages.has(owner))
      continue
    queue.push(file)
  }

  while (queue.length > 0) {
    const file = queue.shift()!
    if (visited.has(file))
      continue
    visited.add(file)
    let content: string
    try {
      content = fs.readFileSync(file, 'utf8')
    }
    catch {
      continue
    }
    for (const request of collectReferenceRequests(file, content)) {
      const packageName = resolveMainPackageOfReference(distDir, file, request)
      if (!packageName || !planPackages.has(packageName) || retained.has(packageName))
        continue
      retained.add(packageName)
      queue.push(...collectFiles(packagePath(distDir, packageName), new Set(['.js', '.json'])))
    }
  }

  return retained
}

export function relocateNodeModulesPackages(options: NodeModulesRelocationOptions): NodeModulesRelocationResult {
  const { distDir, plans, log = () => {} } = options
  const result: NodeModulesRelocationResult = { moved: 0, removed: 0, skipped: 0 }
  const expandedPlans = expandRelocationPlans(distDir, plans)
  const moves: RelocationMove[] = []
  const targetPackagesBySubpackage = new Map<string, Map<string, string>>()

  for (const plan of expandedPlans) {
    const sourcePath = packagePath(distDir, plan.packageName)
    if (!fs.existsSync(sourcePath)) {
      result.skipped++
      continue
    }

    for (const subpackage of plan.subpackages) {
      const targetPath = targetPackagePath(distDir, subpackage, plan.packageName)
      fs.mkdirSync(path.dirname(targetPath), { recursive: true })
      copyDirectory(sourcePath, targetPath)
      moves.push({ packageName: plan.packageName, subpackage, sourcePath, targetPath })
      const targetPackages = targetPackagesBySubpackage.get(subpackage) ?? new Map<string, string>()
      targetPackages.set(plan.packageName, targetPath)
      targetPackagesBySubpackage.set(subpackage, targetPackages)
      result.moved++
      log(`${plan.packageName} -> ${subpackage}`)
    }
  }

  for (const move of moves) {
    const targetPackages = targetPackagesBySubpackage.get(move.subpackage)!
    rewriteMovedPackageRequires(move, distDir, targetPackages)
    rewriteMovedPackageJsonReferences(move, distDir, targetPackages)

    const subpackageDir = path.join(distDir, move.subpackage)
    for (const filePath of collectFiles(subpackageDir, new Set(['.js', '.json']))) {
      if (filePath.includes(`${path.sep}node-modules${path.sep}`)) {
        continue
      }
      rewritePackageReferences(filePath, move.packageName, move.targetPath)
    }
  }

  const retainedMainPackages = computeRetainedMainPackages(distDir, expandedPlans)

  for (const plan of expandedPlans) {
    const sourcePath = packagePath(distDir, plan.packageName)
    if (!fs.existsSync(sourcePath)) {
      continue
    }
    const shouldRemove = plan.mainCopy === 'removeIfUnused'
      && !retainedMainPackages.has(plan.packageName)
      && !hasMainPackageReference(distDir, plan.packageName, plan.subpackages)
    if (shouldRemove) {
      fs.rmSync(sourcePath, { recursive: true, force: true })
      pruneEmptyPackageParents(distDir, plan.packageName)
      result.removed++
    }
  }

  return result
}
