// src/components/GraphTooltip.test.tsx
// @vitest-environment happy-dom
import type { SemanticGraphNode } from '../lib/graph-adapter'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import GraphTooltip from './GraphTooltip'

function makeNode(overrides: Partial<SemanticGraphNode> = {}): SemanticGraphNode {
  return {
    id: 'pages/a.vue',
    path: 'pages/a.vue',
    label: 'pages/a.vue',
    source: 'source',
    fileType: 'vue',
    subpackage: 'pagesA',
    isEntry: false,
    sourceTags: ['SOURCE'],
    statusTags: ['CONFLICT', 'ENTRY'],
    inDegree: 3,
    outDegree: 2,
    radius: 15,
    ...overrides,
  }
}

describe('graphTooltip', () => {
  it('renders nothing without a node', () => {
    const wrapper = mount(GraphTooltip, { props: { node: undefined, x: 0, y: 0 } })
    expect(wrapper.html()).toBe('<!--v-if-->')
  })

  it('shows summary, ownership, degrees and primary tag', () => {
    const wrapper = mount(GraphTooltip, { props: { node: makeNode(), x: 20, y: 30 } })
    const text = wrapper.text()
    expect(text).toContain('pages/a.vue')
    expect(text).toContain('Vue')
    expect(text).toContain('pagesA')
    expect(text).toContain('3 入 / 2 出')
    expect(text).toContain('CONFLICT')
    expect(text).toContain('SOURCE')
    expect(wrapper.find('.graph-tooltip').attributes('style')).toContain('left: 34px')
    expect(wrapper.find('.graph-tooltip-source.source').exists()).toBe(true)
    expect(wrapper.get('.graph-tooltip-heading strong').text()).toBe('pages/a.vue')
  })

  it('falls back to main package label', () => {
    const wrapper = mount(GraphTooltip, { props: { node: makeNode({ subpackage: undefined, chunk: undefined }), x: 0, y: 0 } })
    expect(wrapper.text()).toContain('主包')
  })

  it('shows why an unresolved node cannot be resolved', () => {
    const wrapper = mount(GraphTooltip, { props: { node: makeNode({ source: 'unresolved', sourceTags: ['UNRESOLVED'], unresolvedMessage: '没有匹配到 easycom 组件' }), x: 20, y: 30 } })
    expect(wrapper.text()).toContain('没有匹配到 easycom 组件')
  })

  it('can be dragged by its heading', async () => {
    const wrapper = mount(GraphTooltip, { props: { node: makeNode(), x: 20, y: 30 } })
    await wrapper.get('.graph-tooltip-heading').trigger('pointerdown', { clientX: 40, clientY: 60 })
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 90, clientY: 120 }))
    await nextTick()
    expect(wrapper.get('.graph-tooltip').attributes('style')).toContain('left: 50px')
    expect(wrapper.get('.graph-tooltip').attributes('style')).toContain('top: 60px')
    window.dispatchEvent(new PointerEvent('pointerup'))
  })
})
