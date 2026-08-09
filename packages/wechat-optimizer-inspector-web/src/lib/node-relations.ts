import type { GraphStageLink } from './graph-model'

export interface NodeRelationGroup {
  kind: 'inbound' | 'outbound'
  label: string
  emptyLabel: string
  links: GraphStageLink[]
}

/** 按依赖方向拆分节点关系，供右侧详情面板分组展示。 */
export function createNodeRelationGroups(nodeId: string, links: readonly GraphStageLink[]): NodeRelationGroup[] {
  return [
    {
      kind: 'inbound',
      label: '被引用关系',
      emptyLabel: '当前节点没有被其他模块引用',
      links: links.filter(link => link.target === nodeId),
    },
    {
      kind: 'outbound',
      label: '引用关系',
      emptyLabel: '当前节点没有引用其他模块',
      links: links.filter(link => link.source === nodeId),
    },
  ]
}
