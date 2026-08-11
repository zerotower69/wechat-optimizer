// src/components/GraphSelectionPanel.test.tsx
// @vitest-environment happy-dom
import type { SemanticGraphEdge, SemanticGraphNode } from '../lib/graph-adapter'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { toRaw } from 'vue'
import GraphSelectionPanel, { selectCrossPackageRelations } from './GraphSelectionPanel'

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
    allEdges: [makeEdge('child.vue', 'app.vue'), makeEdge('app.vue', 'lib.js')],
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
    expect(wrapper.get('.tag-row .tag').classes()).toContain('source')
  })

  it('renders full relation names without shortening them', () => {
    const longId = 'pages-userCenter/components/profile/details/UserAssets.js'
    const longNodeIndex = new Map(nodeIndex)
    longNodeIndex.set(longId, makeNode(longId))
    const wrapper = mount(GraphSelectionPanel, {
      props: {
        ...defaultProps(),
        relations: { inbound: [makeEdge(longId, 'app.vue')], outbound: [] },
        nodeIndex: longNodeIndex,
      },
    })

    expect(wrapper.get('.relation-row code').text()).toContain(longId)
    expect(wrapper.get('.relation-row code').text()).not.toContain('…')
  })

  it('renders the complete selected node name without shortening it', () => {
    const label = 'client/tab/homepage/components/CourseSection.js'
    const wrapper = mount(GraphSelectionPanel, {
      props: { ...defaultProps(), node: makeNode(label, { label }) },
    })
    expect(wrapper.get('h2').text()).toBe(label)
    expect(wrapper.get('h2').text()).not.toContain('...')
  })

  it('indexes cross-package relations for the selected package', () => {
    const relations = selectCrossPackageRelations(defaultProps().allEdges, nodeIndex, 'main')
    expect(relations).toEqual([
      expect.objectContaining({ sourcePackage: 'pagesA', targetPackage: 'main' }),
    ])
  })

  it('replaces the static timeline with a locatable cross-package relation list', async () => {
    const wrapper = mount(GraphSelectionPanel, { props: defaultProps() })
    expect(wrapper.find('.placement-timeline').exists()).toBe(false)
    expect(wrapper.get('.cross-package-summary').text()).toContain('pagesA')
    expect(wrapper.get('.cross-package-summary').text()).toContain('主包')
    await wrapper.get('.cross-package-toggle').trigger('click')
    expect(wrapper.get('.cross-package-toggle').attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('.cross-package-row').exists()).toBe(false)
    await wrapper.get('.cross-package-toggle').trigger('click')
    await wrapper.get('.cross-package-row').trigger('click')
    expect(wrapper.emitted('locate')?.[0]).toEqual(['child.vue'])
  })

  it('emits locate for the opposite node and keeps the pinned node untouched', async () => {
    const wrapper = mount(GraphSelectionPanel, { props: defaultProps() })
    const locateButtons = wrapper.findAll('.locate-btn')
    expect(locateButtons[0].find('svg').exists()).toBe(true)
    expect(locateButtons[0].text()).toBe('')
    expect(locateButtons[0].attributes('aria-label')).toBe('定位到 child.vue')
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
    expect(wrapper.get('.selection-panel-actions').classes()).toContain('capsule-button-group')
    expect(wrapper.get('.selection-panel-actions').attributes('aria-label')).toBe('节点操作')
    await wrapper.find('.source-action').trigger('click')
    expect(wrapper.emitted('source')?.[0]).toEqual(['app.vue'])
    await wrapper.findAll('button').find(button => button.text() === '聚焦此节点')!.trigger('click')
    expect(wrapper.emitted('focus')?.[0]).toEqual(['app.vue'])
  })

  it('does not render a source button for non-source nodes', () => {
    const wrapper = mount(GraphSelectionPanel, { props: { ...defaultProps(), node: makeNode('virtual:chunk', { source: 'virtual', sourceTags: ['VIRTUAL'] }) } })
    expect(wrapper.find('.source-action').exists()).toBe(false)
    expect(wrapper.text()).toContain('聚焦此节点')
  })
})
