import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const runtime = readFileSync(new URL('../lib/echarts-runtime.ts', import.meta.url), 'utf8')
const canvas = readFileSync(new URL('./ThemedEChart.tsx', import.meta.url), 'utf8')
const bars = readFileSync(new URL('./SizeImpactChart.tsx', import.meta.url), 'utf8')
const donut = readFileSync(new URL('./SizeShareDonut.tsx', import.meta.url), 'utf8')

describe('echarts integration', () => {
  it('registers only the required charts, components, and export renderers', () => {
    expect(runtime).toMatch(/from 'echarts\/charts'/)
    expect(runtime).toContain('BarChart')
    expect(runtime).toContain('PieChart')
    expect(runtime).toMatch(/from 'echarts\/components'/)
    expect(runtime).toMatch(/from 'echarts\/renderers'/)
    expect(runtime).toContain('CanvasRenderer')
    expect(runtime).toContain('SVGRenderer')
    expect(runtime).not.toMatch(/from ['"]echarts['"]/)
  })

  it('lazy-loads the runtime and exports charts through getDataURL', () => {
    expect(canvas).toMatch(/import\('\.\.\/lib\/echarts-runtime'\)/)
    expect(canvas).toContain('getDataURL')
    expect(canvas).toMatch(/type: 'png'/)
    expect(canvas).toMatch(/type: 'svg'/)
    expect(canvas).toContain('createChart(exportContainer, \'svg\')')
    expect(canvas).toContain('attributeFilter: [\'data-theme\']')
    expect(canvas).toContain('readChartTheme(container)')
  })

  it('uses the shared theme-aware ECharts component for both visualizations', () => {
    expect(bars).toContain('<ThemedEChart')
    expect(donut).toContain('<ThemedEChart')
  })
})
