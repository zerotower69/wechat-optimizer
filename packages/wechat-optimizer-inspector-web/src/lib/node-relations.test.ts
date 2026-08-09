import { describe, expect, it } from 'vitest'
import { createNodeRelationGroups } from './node-relations'

describe('createNodeRelationGroups', () => {
  it('keeps inbound and outbound relationships in separate groups', () => {
    const groups = createNodeRelationGroups('selected', [
      { source: 'parent', target: 'selected' },
      { source: 'selected', target: 'child-a' },
      { source: 'selected', target: 'child-b' },
      { source: 'unrelated-a', target: 'unrelated-b' },
    ])

    expect(groups).toEqual([
      expect.objectContaining({
        kind: 'inbound',
        label: '被引用关系',
        links: [{ source: 'parent', target: 'selected' }],
      }),
      expect.objectContaining({
        kind: 'outbound',
        label: '引用关系',
        links: [
          { source: 'selected', target: 'child-a' },
          { source: 'selected', target: 'child-b' },
        ],
      }),
    ])
  })

  it('provides a specific empty message for each direction', () => {
    const groups = createNodeRelationGroups('selected', [])

    expect(groups.map(group => group.emptyLabel)).toEqual([
      '当前节点没有被其他模块引用',
      '当前节点没有引用其他模块',
    ])
  })
})
