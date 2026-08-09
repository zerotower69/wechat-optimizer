import { describe, expect, it } from 'vitest'
import { selectNodeDecisions } from './node-decisions'

const decisions = [
  {
    id: '/workspace/node_modules/@xiaoe/demo/components/card.js',
    packageName: '@xiaoe/demo',
    strategyName: 'decoration-packages',
    status: 'applied',
    result: { chunk: 'pages-demo/common/vendor', reason: 'package-group:demo' },
  },
  {
    id: '/workspace/node_modules/@xiaoe/demo/components/list.js',
    packageName: '@xiaoe/demo',
    strategyName: 'decoration-packages',
    status: 'applied',
    result: { chunk: 'pages-demo/common/vendor', reason: 'package-group:demo' },
  },
]

describe('selectNodeDecisions', () => {
  it('prefers the exact module decision across source and artifact paths', () => {
    const result = selectNodeDecisions({
      id: 'pages-demo/node-modules/@xiaoe/demo/components/card.js',
      packageName: '@xiaoe/demo',
    }, decisions)

    expect(result).toEqual([expect.objectContaining({
      match: 'module',
      strategyName: 'decoration-packages',
      target: 'pages-demo/common/vendor',
      count: 1,
    })])
  })

  it('falls back to one aggregated package decision when the artifact has no exact source decision', () => {
    const result = selectNodeDecisions({
      id: 'pages-demo/node-modules/@xiaoe/demo/components/card.wxml',
      packageName: '@xiaoe/demo',
    }, decisions)

    expect(result).toEqual([expect.objectContaining({
      match: 'package',
      strategyName: 'decoration-packages',
      status: 'applied',
      target: 'pages-demo/common/vendor',
      reason: 'package-group:demo',
      count: 2,
    })])
  })

  it('returns no decision for a node outside strategy packages', () => {
    expect(selectNodeDecisions({ id: 'src/pages/index.ts' }, decisions)).toEqual([])
  })
})
