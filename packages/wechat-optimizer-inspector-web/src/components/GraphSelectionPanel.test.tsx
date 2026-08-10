// src/components/GraphSelectionPanel.test.tsx
// @vitest-environment happy-dom
import type { SemanticGraphEdge, SemanticGraphNode } from '../lib/graph-adapter'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { toRaw } from 'vue'
import GraphSelectionPanel from './GraphSelectionPanel'

function makeNode(id: string, overrides: Partial<SemanticGraphNode> = {}): SemanticGraphNode {
  return {
    id,
    path: id,
    label: id,
    source: 'source',
    fileType: 'vue',
    isEntry: false,
    sourceTags: ['SOURCE'],
    statusTags: ['ENTRY'],
    inDegree: 1,
    outDegree: 1,
    radius: 15,
    ...overrides,
  }
}

function makeEdge(source: string, target: string): SemanticGraphEdge {
  return { id: `${source}->${target}`, source, target }
}

const nodeIndex = new Map([
  ['app.vue', makeNode('app.vue', { isEntry: true })],
  ['child.vue', makeNode('child.vue', { subpackage: 'pagesA' })],
  ['lib.js', makeNode('lib.js', { packageName: 'lib' })],
])

function defaultProps() {
  return {
    node: nodeIndex.get('app.vue'),
    relations: {
      inbound: [makeEdge('child.vue', 'app.vue')],
      outbound: [makeEdge('app.vue', 'lib.js')],
    },
    nodeIndex,
    stage: 'after',
    decisions: [],
    locatedNodeId: '',
    focusedNodeId: '',
  }
}

describe('graphSelectionPanel', () => {
  it('shows the empty hint without a pinned node', () => {
    const wrapper = mount(GraphSelectionPanel, { props: { ...defaultProps(), node: undefined } })
    expect(wrapper.text()).toContain('选择图中节点查看详情')
  })

  it('renders tags, degrees and relation rows with locate buttons', () => {
    const wrapper = mount(GraphSelectionPanel, { props: defaultProps() })
    const text = wrapper.text()
    expect(text).toContain('SOURCE')
    expect(text).toContain('ENTRY')
    expect(text).toContain('1 入 / 1 出')
    expect(wrapper.findAll('.locate-btn')).toHaveLength(2)
  })

  it('emits locate for the opposite node and keeps the pinned node untouched', async () => {
    const wrapper = mount(GraphSelectionPanel, { props: defaultProps() })
    const locateButtons = wrapper.findAll('.locate-btn')
    await locateButtons[0].trigger('click')
    expect(wrapper.emitted('locate')?.[0]).toEqual(['child.vue'])
    expect(toRaw(wrapper.props('node'))).toBe(nodeIndex.get('app.vue'))
    await locateButtons[1].trigger('click')
    expect(wrapper.emitted('locate')?.[1]).toEqual(['lib.js'])
  })

  it('disables locate for the already located target', () => {
    const wrapper = mount(GraphSelectionPanel, { props: { ...defaultProps(), locatedNodeId: 'child.vue' } })
    const disabled = wrapper.findAll('.locate-btn').find(button => button.attributes('disabled') !== undefined)
    expect(disabled).toBeDefined()
  })

  it('emits source and focus as independent actions', async () => {
    const wrapper = mount(GraphSelectionPanel, { props: defaultProps() })
    await wrapper.find('.source-action').trigger('click')
    expect(wrapper.emitted('source')?.[0]).toEqual(['app.vue'])
    await wrapper.findAll('button').find(button => button.text() === '聚焦此节点')!.trigger('click')
    expect(wrapper.emitted('focus')?.[0]).toEqual(['app.vue'])
  })
})
