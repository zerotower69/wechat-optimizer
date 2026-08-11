export interface GraphCanvasTheme {
  nodeFill: string
  nodeText: string
  labelFill: string
  labelText: string
  labelBorder: string
  edge: string
  font: string
}

export interface GraphNodeVisual {
  radius: number
  glyph: string
  color: string
  dashed: boolean
  pinned: boolean
  located: boolean
  dimmed?: boolean
  pinnedColor: string
  locatedCore: string
  locatedGlow: string
  label?: string
  theme: GraphCanvasTheme
}

export interface VisCustomRendererInput {
  ctx: CanvasRenderingContext2D
  x: number
  y: number
  state: { selected: boolean, hover: boolean }
}

export const defaultGraphCanvasTheme: GraphCanvasTheme = {
  nodeFill: '#182431',
  nodeText: '#E4EDF5',
  labelFill: '#151F2A',
  labelText: '#E4EDF5',
  labelBorder: '#44586C',
  edge: '#70869B',
  font: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
}

const FILE_TYPE_GLYPH: Record<string, string> = {
  vue: 'V',
  ts: 'TS',
  js: 'JS',
  json: '{}',
  css: '#',
  wxml: '<>',
  wxss: '#',
  image: 'IMG',
  font: 'F',
  other: '·',
}

export function graphNodeGlyph(fileType: string): string {
  return FILE_TYPE_GLYPH[fileType] ?? '·'
}

export function graphNodeDisplayRadius(radius: number): number {
  if (radius >= 26)
    return 19
  if (radius >= 20)
    return 17
  return 15
}

export function readGraphCanvasTheme(element: HTMLElement): GraphCanvasTheme {
  const styles = getComputedStyle(element)
  const value = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback
  return {
    nodeFill: value('--workspace-node', defaultGraphCanvasTheme.nodeFill),
    nodeText: value('--workspace-node-text', defaultGraphCanvasTheme.nodeText),
    labelFill: value('--workspace-head', defaultGraphCanvasTheme.labelFill),
    labelText: value('--text', defaultGraphCanvasTheme.labelText),
    labelBorder: value('--workspace-node-border', defaultGraphCanvasTheme.labelBorder),
    edge: value('--workspace-edge', defaultGraphCanvasTheme.edge),
    font: value('--mono', defaultGraphCanvasTheme.font),
  }
}

export function createGraphNodeRenderer(visual: GraphNodeVisual) {
  return ({ ctx, x, y, state }: VisCustomRendererInput) => {
    const active = state.selected || state.hover || visual.pinned || visual.located
    const opacity = visual.dimmed ? (state.hover ? 0.72 : 0.26) : 1
    const ringColor = visual.located ? visual.locatedCore : visual.pinned || state.selected ? visual.pinnedColor : visual.color
    const glowColor = visual.located ? visual.locatedGlow : ringColor
    const radius = graphNodeDisplayRadius(visual.radius)
    return {
      drawNode() {
        ctx.save()
        ctx.globalAlpha = opacity
        if (active) {
          ctx.shadowColor = glowColor
          ctx.shadowBlur = visual.located ? 18 : state.hover ? 12 : 15
          ctx.beginPath()
          ctx.arc(x, y, radius + 2.5, 0, Math.PI * 2)
          ctx.strokeStyle = withAlpha(glowColor, visual.located ? 0.72 : 0.48)
          ctx.lineWidth = visual.located ? 2.4 : 1.8
          ctx.stroke()
          ctx.shadowBlur = 0
        }
        ctx.beginPath()
        ctx.arc(x, y, radius, 0, Math.PI * 2)
        ctx.fillStyle = visual.theme.nodeFill
        ctx.fill()
        ctx.fillStyle = withAlpha(visual.color, state.hover ? 0.2 : 0.11)
        ctx.fill()
        ctx.strokeStyle = ringColor
        ctx.lineWidth = active ? 2.2 : 1.7
        ctx.setLineDash(visual.dashed ? [4, 3] : [])
        ctx.stroke()
        ctx.setLineDash([])
        ctx.fillStyle = visual.theme.nodeText
        ctx.font = `600 ${glyphFontSize(visual.glyph, radius)}px ${visual.theme.font}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(visual.glyph, x, y + 0.5)
        ctx.restore()
      },
      drawExternalLabel: visual.label
        ? () => drawLabel(ctx, x, y + radius + 9, visual.label as string, visual.theme, opacity)
        : undefined,
      nodeDimensions: { width: radius * 2, height: radius * 2 },
    }
  }
}

function drawLabel(ctx: CanvasRenderingContext2D, x: number, y: number, label: string, theme: GraphCanvasTheme, opacity: number) {
  ctx.save()
  ctx.globalAlpha = opacity
  const value = label.length > 28 ? `${label.slice(0, 27)}…` : label
  ctx.font = `500 9px ${theme.font}`
  const width = Math.ceil(ctx.measureText(value).width) + 12
  const height = 20
  const left = x - width / 2
  const top = y
  roundedRect(ctx, left, top, width, height, 5)
  ctx.fillStyle = theme.labelFill
  ctx.fill()
  ctx.strokeStyle = theme.labelBorder
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = theme.labelText
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(value, x, top + height / 2 + 0.5)
  ctx.restore()
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + width - radius, y)
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius)
  ctx.lineTo(x + width, y + height - radius)
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height)
  ctx.lineTo(x + radius, y + height)
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius)
  ctx.lineTo(x, y + radius)
  ctx.quadraticCurveTo(x, y, x + radius, y)
  ctx.closePath()
}

function glyphFontSize(glyph: string, radius: number): number {
  if (glyph.length >= 3)
    return Math.max(7, radius * 0.42)
  if (glyph.length === 2)
    return Math.max(8, radius * 0.5)
  return Math.max(9, radius * 0.64)
}

function withAlpha(color: string, alpha: number): string {
  const normalized = color.trim()
  const match = /^#([0-9a-f]{6})$/i.exec(normalized)
  if (!match)
    return normalized
  const value = Number.parseInt(match[1], 16)
  return `rgba(${value >> 16}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`
}
