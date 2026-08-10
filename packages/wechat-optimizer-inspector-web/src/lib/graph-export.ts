// src/lib/graph-export.ts
import type { SemanticGraph, SemanticGraphNode } from './graph-adapter'
import type { GraphPalettePreferences } from './graph-preferences'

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

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

export function exportCanvasPng(canvas: HTMLCanvasElement, filename: string, background = '#101821'): Promise<boolean> {
  return new Promise((resolve) => {
    const exportCanvas = document.createElement('canvas')
    exportCanvas.width = canvas.width
    exportCanvas.height = canvas.height
    const context = exportCanvas.getContext('2d')
    if (!context) {
      resolve(false)
      return
    }
    context.fillStyle = background
    context.fillRect(0, 0, exportCanvas.width, exportCanvas.height)
    context.drawImage(canvas, 0, 0)
    exportCanvas.toBlob((blob) => {
      if (!blob) {
        resolve(false)
        return
      }
      downloadBlob(blob, filename)
      resolve(true)
    }, 'image/png')
  })
}

export interface SvgSnapshotInput {
  graph: SemanticGraph
  positions: Record<string, { x: number, y: number }>
  palette: GraphPalettePreferences
  padding?: number
}

/** 用语义 Graph 与稳定坐标重建静态 SVG：保留节点编码、边颜色与箭头，不含动画。 */
export function buildSvgSnapshot(input: SvgSnapshotInput): string {
  const padding = input.padding ?? 40
  const positioned = input.graph.nodes.filter(node => input.positions[node.id])
  if (positioned.length === 0) {
    return '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200">'
      + '<text x="16" y="24" fill="#91A2B3" font-size="12">empty graph</text></svg>'
  }
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const node of positioned) {
    const position = input.positions[node.id]
    minX = Math.min(minX, position.x - node.radius)
    minY = Math.min(minY, position.y - node.radius)
    maxX = Math.max(maxX, position.x + node.radius)
    maxY = Math.max(maxY, position.y + node.radius)
  }
  const width = Math.ceil(maxX - minX + padding * 2)
  const height = Math.ceil(maxY - minY + padding * 2)
  const tx = (x: number) => Math.round(x - minX + padding)
  const ty = (y: number) => Math.round(y - minY + padding)
  const positionedIds = new Set(positioned.map(node => node.id))
  const edges = input.graph.edges.filter(edge => positionedIds.has(edge.source) && positionedIds.has(edge.target))
  const lines = edges.map((edge) => {
    const from = input.positions[edge.source]
    const to = input.positions[edge.target]
    return `<line x1="${tx(from.x)}" y1="${ty(from.y)}" x2="${tx(to.x)}" y2="${ty(to.y)}" stroke="#70869B" stroke-width="1.2" opacity="0.7" marker-end="url(#arrow)" />`
  })
  const circles = positioned.map((node) => {
    const position = input.positions[node.id]
    const stroke = paletteColor(node, input.palette)
    const dash = node.source === 'unresolved' ? ' stroke-dasharray="4 4"' : ''
    const glyph = FILE_TYPE_GLYPH[node.fileType] ?? '·'
    return `<circle cx="${tx(position.x)}" cy="${ty(position.y)}" r="${node.radius}" fill="#182431" stroke="${stroke}" stroke-width="2"${dash} />`
      + `<text x="${tx(position.x)}" y="${ty(position.y) + 4}" text-anchor="middle" fill="#E4EDF5" font-size="10" font-family="ui-monospace, Menlo, monospace">${glyph}</text>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
    + `<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">`
    + `<path d="M 0 0 L 10 5 L 0 10 z" fill="#7990A7" /></marker></defs>`
    + `<rect width="${width}" height="${height}" fill="#101821" />${
      lines.join('')
    }${circles.join('')
    }</svg>`
}

function paletteColor(node: SemanticGraphNode, palette: GraphPalettePreferences): string {
  switch (node.source) {
    case 'npm':
      return palette.npm.toUpperCase()
    case 'chunk':
      return palette.chunk.toUpperCase()
    case 'virtual':
      return palette.virtual.toUpperCase()
    case 'asset':
      return palette.asset.toUpperCase()
    case 'unresolved':
      return palette.unresolved.toUpperCase()
    default:
      return palette.source.toUpperCase()
  }
}
