// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { defaultGraphPreferences } from '../lib/graph-preferences'
import GraphSettingsModal from './GraphSettingsModal'

function mountModal(prefs = defaultGraphPreferences()) {
  return mount(GraphSettingsModal, { props: { open: true, prefs } })
}

describe('graphSettingsModal', () => {
  it('renders nothing while closed', () => {
    const wrapper = mount(GraphSettingsModal, { props: { open: false, prefs: defaultGraphPreferences() } })
    expect(wrapper.html()).toBe('<!--v-if-->')
  })

  it('renders three tabs and switches panes', async () => {
    const wrapper = mountModal()
    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs.map(tab => tab.text())).toEqual(['图谱', '动画', '外观'])
    await tabs[1].trigger('click')
    expect(wrapper.find('.settings-pane').text()).toContain('依赖连线流光')
    await tabs[2].trigger('click')
    expect(wrapper.findAll('.palette-grid input[type="color"]').length).toBe(9)
  })

  it('disables save until the draft is dirty', async () => {
    const wrapper = mountModal()
    const save = wrapper.findAll('button').find(button => button.text() === '保存配置')!
    expect(save.attributes('disabled')).toBeDefined()
    const input = wrapper.find('input[type="number"]')
    await input.setValue(240)
    expect(save.attributes('disabled')).toBeUndefined()
  })

  it('emits save with clamped preferences', async () => {
    const wrapper = mountModal()
    await wrapper.find('input[type="number"]').setValue(5)
    await wrapper.findAll('button').find(button => button.text() === '保存配置')!.trigger('click')
    const saved = wrapper.emitted('save')![0][0] as { maxVisibleNodes: number }
    expect(saved.maxVisibleNodes).toBe(20)
  })

  it('emits close on cancel and escape', async () => {
    const wrapper = mountModal()
    await wrapper.findAll('button').find(button => button.text() === '取消')!.trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
    await wrapper.find('.settings-modal').trigger('keydown', { key: 'Escape' })
    expect(wrapper.emitted('close')).toHaveLength(2)
  })

  it('shows the performance warning above 200 nodes', async () => {
    const wrapper = mountModal()
    await wrapper.find('input[type="number"]').setValue(300)
    expect(wrapper.find('.settings-warning').exists()).toBe(true)
  })

  it('restores current tab defaults only', async () => {
    const prefs = defaultGraphPreferences()
    prefs.maxVisibleNodes = 300
    prefs.palette.npm = '#123456'
    const wrapper = mountModal(prefs)
    await wrapper.findAll('button').find(button => button.text() === '恢复默认')!.trigger('click')
    const input = wrapper.find('input[type="number"]').element as HTMLInputElement
    expect(input.value).toBe('160')
    await wrapper.findAll('[role="tab"]')[2].trigger('click')
    const npmColor = wrapper.findAll('.palette-grid input[type="color"]').find(item => (item.element as HTMLInputElement).value === '#123456')
    expect(npmColor).toBeDefined()
  })

  it('requires confirmation before restoring all preferences', async () => {
    const prefs = defaultGraphPreferences()
    prefs.maxVisibleNodes = 300
    const wrapper = mountModal(prefs)
    await wrapper.find('button[aria-label="恢复默认选项菜单"]').trigger('click')
    await wrapper.findAll('.split-menu button').find(button => button.text() === '恢复全部配置')!.trigger('click')
    expect(wrapper.find('.confirm-strip').exists()).toBe(true)
    await wrapper.findAll('.confirm-strip button').find(button => button.text() === '确认恢复')!.trigger('click')
    expect(wrapper.find('.confirm-strip').exists()).toBe(false)
    const save = wrapper.findAll('button').find(button => button.text() === '保存配置')!
    expect(save.attributes('disabled')).toBeUndefined()
  })
})
