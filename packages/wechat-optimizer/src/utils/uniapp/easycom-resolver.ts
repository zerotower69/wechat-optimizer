import fs from 'node:fs'
import path from 'node:path'

export interface EasycomRule {
  matcher: string
  replacement: string
  source: 'custom'
}

export interface EasycomCandidate {
  path: string
  source: 'autoscan' | 'custom'
}

export interface EasycomResolution {
  tag: string
  matched?: EasycomCandidate
  candidates: readonly EasycomCandidate[]
  rule?: EasycomRule
  diagnostics: readonly {
    kind: 'easycom-conflict' | 'easycom-unresolved'
    message: string
  }[]
}

interface EasycomDiagnostic {
  kind: 'easycom-conflict' | 'easycom-unresolved'
  message: string
}

interface EasycomConfig {
  autoscan?: boolean
  custom?: Record<string, string>
}

const componentExtensions = ['.vue', '.uvue', '.jsx', '.tsx'] as const

/** 离线复现确定性 easycom 规则；构建期应优先使用 uni-app 的 matchEasycom。 */
export class EasycomResolver {
  private readonly root: string
  private readonly config: EasycomConfig
  private readonly cache = new Map<string, EasycomResolution>()

  constructor(root: string, config: EasycomConfig = {}) {
    this.root = path.resolve(root)
    this.config = config
  }

  resolve(tag: string): EasycomResolution {
    const cached = this.cache.get(tag)
    if (cached)
      return cached

    const custom = this.resolveCustom(tag)
    const candidates = custom
      ? [custom]
      : this.config.autoscan === false ? [] : this.resolveAutoscan(tag)
    const diagnostics: EasycomDiagnostic[] = []
    if (candidates.length > 1) {
      diagnostics.push({
        kind: 'easycom-conflict',
        message: `Multiple easycom candidates matched ${tag}; the stable first candidate is selected.`,
      })
    }
    if (!candidates.length) {
      diagnostics.push({
        kind: 'easycom-unresolved',
        message: `No easycom component matched ${tag}.`,
      })
    }
    const result: EasycomResolution = {
      tag,
      matched: candidates[0],
      candidates,
      rule: custom ? this.findRule(tag) : undefined,
      diagnostics,
    }
    this.cache.set(tag, result)
    return result
  }

  clear(): void {
    this.cache.clear()
  }

  private resolveCustom(tag: string): EasycomCandidate | undefined {
    const rule = this.findRule(tag)
    if (!rule)
      return undefined
    const match = new RegExp(rule.matcher).exec(tag)
    if (!match)
      return undefined
    const relativePath = rule.replacement.replace(/\$(\d+)/g, (_, index: string) => match[Number(index)] ?? '')
    const resolved = this.resolveComponentPath(relativePath)
    return resolved ? { path: resolved, source: 'custom' } : undefined
  }

  private findRule(tag: string): EasycomRule | undefined {
    for (const [matcher, replacement] of Object.entries(this.config.custom ?? {})) {
      if (new RegExp(matcher).test(tag))
        return { matcher, replacement, source: 'custom' }
    }
    return undefined
  }

  private resolveAutoscan(tag: string): EasycomCandidate[] {
    const name = tag.replace(/^.*:/, '').replace(/-([a-z])/g, (_, char: string) => char.toUpperCase())
    const roots = [
      path.join(this.root, 'components', tag),
      path.join(this.root, 'components', name),
      ...this.findUniModuleComponentRoots(tag, name),
    ]
    const candidates = roots.flatMap(root => componentExtensions.map(extension => path.join(root, `${path.basename(root)}${extension}`)))
      .filter(filePath => fs.existsSync(filePath))
      .map(filePath => ({ path: path.relative(this.root, filePath).split(path.sep).join('/'), source: 'autoscan' as const }))
    return [...new Map(candidates.map(candidate => [candidate.path, candidate])).values()]
      .sort((left, right) => left.path.localeCompare(right.path))
  }

  private findUniModuleComponentRoots(tag: string, name: string): string[] {
    const modulesRoot = path.join(this.root, 'uni_modules')
    if (!fs.existsSync(modulesRoot))
      return []
    return fs.readdirSync(modulesRoot, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => path.join(modulesRoot, entry.name, 'components', tag, `${tag}`))
      .concat(fs.readdirSync(modulesRoot, { withFileTypes: true })
        .filter(entry => entry.isDirectory())
        .map(entry => path.join(modulesRoot, entry.name, 'components', name, `${name}`)))
  }

  private resolveComponentPath(request: string): string | undefined {
    const normalized = request.replace(/^@\//, '').replace(/^~@\//, '')
    const absolute = path.resolve(this.root, normalized)
    const candidates = componentExtensions.map(extension => absolute.endsWith(extension) ? absolute : `${absolute}${extension}`)
    candidates.push(path.join(absolute, `${path.basename(absolute)}.vue`))
    const match = candidates.find(candidate => fs.existsSync(candidate))
    return match ? path.relative(this.root, match).split(path.sep).join('/') : undefined
  }
}
