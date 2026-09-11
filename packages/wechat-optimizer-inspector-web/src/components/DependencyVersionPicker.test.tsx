// @vitest-environment happy-dom
import type { DependencyCompatibilityResponse, PackageVersionsResponse, ProjectDependency } from '@kaitow/wechat-optimizer-inspector/client'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import DependencyVersionPicker from './DependencyVersionPicker'

const registry = { url: 'https://registry.npmmirror.com', source: 'project-npmrc' as const, configFile: '.npmrc' as const }
const dependency: ProjectDependency = { name: 'vue', current: '^3.4.0', section: 'dependencies', registry }
const versions: PackageVersionsResponse = { name: 'vue', latest: '3.6.0', tags: { latest: '3.6.0' }, versions: ['3.6.0', '3.5.0'], registry }
const incompatible: DependencyCompatibilityResponse = {
  name: 'vue',
  version: '3.6.0',
  compatible: false,
  blocking: true,
  peers: [{ name: 'typescript', required: '^6.0.0', optional: false, installedVersion: '5.9.2', status: 'incompatible', reason: '版本不兼容。' }],
}

describe('dependency version picker', () => {
  it('requests versions when the V trigger opens for the first time', async () => {
    const wrapper = mount(DependencyVersionPicker, { props: { dependency } })
    await wrapper.get('.dependency-version-trigger').trigger('click')
    expect(wrapper.emitted('toggle')).toHaveLength(1)
    expect(wrapper.emitted('load')).toHaveLength(1)
  })

  it('shows a scrollable version list and emits selection and installation', async () => {
    const wrapper = mount(DependencyVersionPicker, { props: { dependency, versions, open: true, installEnabled: true, selectedVersion: '3.6.0', compatibility: { name: 'vue', version: '3.6.0', compatible: true, blocking: false, peers: [] } } })
    const options = wrapper.findAll('.dependency-version-option')
    expect(options).toHaveLength(2)
    expect(wrapper.text()).toContain('registry.npmmirror.com')
    await options[1].trigger('click')
    expect(wrapper.emitted('select')?.[0]).toEqual(['3.5.0'])
    await wrapper.get('.dependency-install-button').trigger('click')
    expect(wrapper.emitted('install')).toHaveLength(1)
  })

  it('shows peer incompatibility and blocks installation', async () => {
    const wrapper = mount(DependencyVersionPicker, { props: { dependency, versions, open: true, installEnabled: true, selectedVersion: '3.6.0', compatibility: incompatible } })
    expect(wrapper.text()).toContain('typescript')
    expect(wrapper.text()).toContain('存在核心依赖不兼容，禁止安装。')
    expect(wrapper.get('.dependency-install-button').attributes('disabled')).toBeDefined()
    await wrapper.get('.dependency-install-button').trigger('click')
    expect(wrapper.emitted('install')).toBeUndefined()
  })

  it('supports retrying the version request after a fetch failure', async () => {
    const wrapper = mount(DependencyVersionPicker, { props: { dependency, open: true, error: 'fetch failed' } })
    expect(wrapper.text()).toContain('fetch failed')
    await wrapper.get('.dependency-version-registry button').trigger('click')
    expect(wrapper.emitted('load')).toHaveLength(1)
  })
})
