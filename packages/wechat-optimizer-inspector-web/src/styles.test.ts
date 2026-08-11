import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const styles = readFileSync(new URL('./styles.css', import.meta.url), 'utf8')
const sourceModal = readFileSync(new URL('./components/SourceModalHost.tsx', import.meta.url), 'utf8')

describe('authorization gate layout', () => {
  it('keeps equal top and bottom spacing when embedded in the source modal', () => {
    expect(styles).toMatch(/\.gate-wrap\s*\{[^}]*margin:\s*8vh auto;/)
  })
})

describe('source modal width', () => {
  it('marks states without source content as compact', () => {
    expect(sourceModal).toContain('class={[\'modal-panel\', !ready && \'compact\']}')
  })

  it('limits compact source dialogs to 640 pixels', () => {
    expect(styles).toMatch(/\.modal-panel\.compact\s*\{[^}]*width:\s*min\(640px,\s*100%\);/)
  })
})

describe('analysis pipeline progress', () => {
  it('includes the summary, continuous progress fill, and integrated stage layout', () => {
    expect(styles).toContain('.pipeline-summary')
    expect(styles).toContain('.pipeline-progress-fill')
    expect(styles).toContain('.pipeline-steps')
    expect(styles).toContain('.pipeline-step')
  })

  it('adds a left-to-right shimmer and disables it for reduced motion', () => {
    expect(styles).toContain('.pipeline-progress-fill::after')
    expect(styles).toMatch(/animation:\s*pipeline-shimmer/)
    expect(styles).toContain('@keyframes pipeline-shimmer')
    expect(styles).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*animation-duration:\s*\.001ms/)
  })
})

describe('graph workspace layout', () => {
  it('fills the viewport and stretches every graph canvas layer', () => {
    expect(styles).toMatch(/\.analysis-workspace\s*\{[^}]*height:\s*calc\(100dvh\s*-\s*\d+px\)/)
    expect(styles).toMatch(/\.graph-card\s*\{[^}]*grid-template-rows:\s*minmax\(0,\s*1fr\)\s+auto/)
    expect(styles).toMatch(/\.physics-graph,\s*\.physics-graph-canvas\s*\{[^}]*width:\s*100%;[^}]*height:\s*100%/)
    expect(styles).toMatch(/\.physics-graph-overlay\s*\{[^}]*position:\s*absolute;[^}]*inset:\s*0/)
  })

  it('styles analysis stages as a themed segmented control', () => {
    expect(styles).toMatch(/\.stage-tabs\s*\{[^}]*display:\s*inline-flex/)
    expect(styles).toMatch(/\.stage-tabs button\.active\s*\{[^}]*background:\s*var\(--accent-soft\)/)
    expect(styles).toMatch(/\.stage-tabs button:hover:not\(:disabled\)/)
  })

  it('keeps padded separation between the graph toolbar and workspace', () => {
    expect(styles).toMatch(/\.analysis-toolbar\s*\{[^}]*margin-bottom:\s*10px;[^}]*padding:\s*0 10px;/)
  })

  it('restores the themed graph tooltip surface', () => {
    expect(styles).toMatch(/\.graph-tooltip\s*\{[^}]*position:\s*absolute;[^}]*backdrop-filter:\s*blur\(12px\)/)
    expect(styles).toContain('.graph-tooltip-heading')
    expect(styles).toContain('.graph-tooltip-source.source')
  })

  it('styles selection tags, focus hints, and collapsible cross-package relations', () => {
    expect(styles).toMatch(/\.selection-panel \.tag\s*\{[^}]*border-radius:\s*999px/)
    expect(styles).toContain('.selection-panel .focus-hint')
    expect(styles).toContain('.cross-package-toggle')
  })

  it('groups graph actions into a connected capsule control', () => {
    expect(styles).toMatch(/\.capsule-button-group\s*\{[^}]*border-radius:\s*999px/)
    expect(styles).toMatch(/\.capsule-button-group button\s*\{[^}]*border-left:\s*1px solid var\(--border\)/)
    expect(styles).toMatch(/\.capsule-button-group button:first-child\s*\{[^}]*border-left:\s*0/)
    expect(styles).toMatch(/\.source-toolbar-actions button\s*\{[^}]*min-height:\s*34px/)
  })
})

describe('application themes', () => {
  it('keeps the original dark surface colors as defaults', () => {
    expect(styles).toMatch(/:root\s*\{[\s\S]*--bg:\s*#0c1219/)
    expect(styles).toMatch(/:root\s*\{[\s\S]*--bg-panel:\s*#151e29/)
    expect(styles).toContain('--box-shadow-panel: 0 0 #0000')
  })

  it('defines a light theme using the same semantic CSS variables', () => {
    expect(styles).toContain(':root[data-theme=\'light\']')
    expect(styles).toMatch(/:root\[data-theme='light'\][\s\S]*--bg-panel:\s*#ffffff/)
    expect(styles).toContain('background: var(--workspace-graph)')
  })
})
