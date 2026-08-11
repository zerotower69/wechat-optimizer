import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const viteConfig = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8')
const tailwindStyles = readFileSync(new URL('./tailwind.css', import.meta.url), 'utf8')
const chartCanvas = readFileSync(new URL('./components/ThemedEChart.tsx', import.meta.url), 'utf8')
const impactChart = readFileSync(new URL('./components/SizeImpactChart.tsx', import.meta.url), 'utf8')
const shareChart = readFileSync(new URL('./components/SizeShareDonut.tsx', import.meta.url), 'utf8')

describe('tailwind integration', () => {
  it('uses the Vite plugin without importing Preflight', () => {
    expect(viteConfig).toMatch(/from '@tailwindcss\/vite'/)
    expect(viteConfig).toContain('tailwindcss()')
    expect(tailwindStyles).toContain('tailwindcss/theme.css')
    expect(tailwindStyles).toContain('tailwindcss/utilities.css')
    expect(tailwindStyles).not.toContain('tailwindcss/preflight.css')
  })

  it('defines semantic chart classes with Tailwind apply', () => {
    expect(tailwindStyles).toContain('.chart-heading')
    expect(tailwindStyles).toContain('.chart-export-button')
    expect(tailwindStyles).toContain('.theme-toggle')
    expect(tailwindStyles).toContain('.ui-panel')
    expect(tailwindStyles).toContain('.ui-popover')
    expect(tailwindStyles).toContain('--shadow-floating')
    expect(tailwindStyles).toContain('@apply')
  })

  it('uses tree-shakeable Lucide icons in the chart components', () => {
    expect(chartCanvas).toMatch(/from '@lucide\/vue'/)
    expect(chartCanvas).toContain('<Download')
    expect(impactChart).toContain('<ChartNoAxesColumn')
    expect(shareChart).toContain('<ChartPie')
  })
})
