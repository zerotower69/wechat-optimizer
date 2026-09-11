import type { DependencySection, ProjectDependency } from '@kaitow/wechat-optimizer-inspector/client'

export const DEPENDENCY_SECTION_LABELS: Record<DependencySection, string> = {
  dependencies: '运行依赖',
  devDependencies: '开发依赖',
  optionalDependencies: '可选依赖',
  peerDependencies: 'Peer 依赖',
}

export function filterProjectDependencies(dependencies: readonly ProjectDependency[], query: string, section: DependencySection | 'all'): ProjectDependency[] {
  const keyword = query.trim().toLowerCase()
  return dependencies.filter(dependency => (section === 'all' || dependency.section === section) && (!keyword || dependency.name.toLowerCase().includes(keyword) || dependency.current.toLowerCase().includes(keyword)))
}

export function isExactCurrentVersion(current: string, version: string): boolean {
  return current === version || current.replace(/^[~^=\s]+/, '') === version
}

export function registryDisplayName(registryUrl: string): string {
  try {
    const url = new URL(registryUrl)
    return `${url.host}${url.pathname === '/' ? '' : url.pathname.replace(/\/$/, '')}`
  }
  catch {
    return registryUrl
  }
}
