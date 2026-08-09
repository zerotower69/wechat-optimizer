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
