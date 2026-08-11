import { describe, expect, it } from 'vitest'
import { filterProjectDependencies, isExactCurrentVersion, registryDisplayName } from './dependency-view-model'

const dependencies = [
  { name: 'vue', current: '^3.5.0', section: 'dependencies' as const, registry: { url: 'https://registry.npmjs.org', source: 'default' as const } },
  { name: 'vitest', current: '^3.2.0', section: 'devDependencies' as const, registry: { url: 'https://registry.npmjs.org', source: 'default' as const } },
]

describe('dependency view model', () => {
  it('filters dependencies by section and keyword', () => {
    expect(filterProjectDependencies(dependencies, 'vit', 'all').map(item => item.name)).toEqual(['vitest'])
    expect(filterProjectDependencies(dependencies, '', 'dependencies').map(item => item.name)).toEqual(['vue'])
  })

  it('recognizes exact and prefixed current versions', () => {
    expect(isExactCurrentVersion('^3.5.0', '3.5.0')).toBe(true)
    expect(isExactCurrentVersion('>=3.5.0', '3.5.0')).toBe(false)
  })

  it('formats registry URLs without credentials or protocol noise', () => {
    expect(registryDisplayName('https://registry.example.com/npm/')).toBe('registry.example.com/npm')
  })
})
