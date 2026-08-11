import { describe, expect, it, vi } from 'vitest'
import { createGraphNodeRenderer, defaultGraphCanvasTheme, graphNodeDisplayRadius, graphNodeGlyph } from './graph-node-renderer'

function fakeContext() {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn(() => ({ width: 40 })),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    shadowColor: '',
    shadowBlur: 0,
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 0,
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
  } as unknown as CanvasRenderingContext2D
}

describe('graph node renderer', () => {
  it('maps file types to compact glyphs', () => {
    expect(graphNodeGlyph('vue')).toBe('V')
    expect(graphNodeGlyph('ts')).toBe('TS')
    expect(graphNodeGlyph('image')).toBe('IMG')
    expect(graphNodeDisplayRadius(15)).toBe(15)
    expect(graphNodeDisplayRadius(20)).toBe(17)
    expect(graphNodeDisplayRadius(26)).toBe(19)
  })

  it('draws a circular glyph node with a selected glow', () => {
    const context = fakeContext()
    const renderer = createGraphNodeRenderer({
      radius: 15,
      glyph: 'TS',
      color: '#5AA7FF',
      dashed: false,
      pinned: false,
      located: false,
      pinnedColor: '#4BD28A',
      locatedCore: '#F6C453',
      locatedGlow: '#D99A2B',
      theme: defaultGraphCanvasTheme,
    })
    const result = renderer({ ctx: context, x: 20, y: 30, state: { selected: true, hover: false } })
    result.drawNode()
    expect(result.nodeDimensions).toEqual({ width: 30, height: 30 })
    expect(context.arc).toHaveBeenCalledWith(20, 30, 17.5, 0, Math.PI * 2)
    expect(context.arc).toHaveBeenCalledWith(20, 30, 15, 0, Math.PI * 2)
    expect(context.fillText).toHaveBeenCalledWith('TS', 20, 30.5)
  })

  it('keeps full labels outside the node only when requested', () => {
    const context = fakeContext()
    const renderer = createGraphNodeRenderer({
      radius: 15,
      glyph: 'V',
      color: '#5AA7FF',
      dashed: false,
      pinned: false,
      located: false,
      pinnedColor: '#4BD28A',
      locatedCore: '#F6C453',
      locatedGlow: '#D99A2B',
      label: 'src/pages/index/index.vue',
      theme: defaultGraphCanvasTheme,
    })
    const result = renderer({ ctx: context, x: 20, y: 30, state: { selected: false, hover: false } })
    expect(result.drawExternalLabel).toBeTypeOf('function')
    result.drawExternalLabel?.()
    expect(context.fillText).toHaveBeenCalledWith('src/pages/index/index.vue', 20, 64.5)
  })

  it('dims background nodes while allowing hover emphasis', () => {
    const context = fakeContext()
    const renderer = createGraphNodeRenderer({
      radius: 15,
      glyph: 'JS',
      color: '#5AA7FF',
      dashed: false,
      pinned: false,
      located: false,
      dimmed: true,
      pinnedColor: '#4BD28A',
      locatedCore: '#F6C453',
      locatedGlow: '#D99A2B',
      theme: defaultGraphCanvasTheme,
    })

    renderer({ ctx: context, x: 20, y: 30, state: { selected: false, hover: false } }).drawNode()
    expect(context.globalAlpha).toBe(0.26)

    renderer({ ctx: context, x: 20, y: 30, state: { selected: false, hover: true } }).drawNode()
    expect(context.globalAlpha).toBe(0.72)
  })
})
