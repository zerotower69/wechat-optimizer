import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultChartTheme, readChartTheme } from './chart-theme'

afterEach(() => vi.unstubAllGlobals())

describe('chart theme', () => {
  it('keeps the existing dark chart palette as the fallback', () => {
    expect(defaultChartTheme).toMatchObject({
      text: '#dce5ee',
      panel: '#131b25',
      tooltip: '#0b1118',
      blue: '#5aa7ff',
      green: '#4bd28a',
    })
  })

  it('reads semantic application variables for the active theme', () => {
    const values: Record<string, string> = {
      '--text': '#17212b',
      '--text-dim': '#607080',
      '--bg-panel': '#ffffff',
      '--border': '#cbd6e2',
      '--bg': '#f3f6fa',
      '--accent': '#0284c7',
      '--error': '#dc3748',
      '--ok': '#16845b',
      '--warn': '#b77908',
    }
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (name: string) => values[name] ?? '' }))
    expect(readChartTheme({} as HTMLElement)).toMatchObject({ panel: '#ffffff', tooltip: '#f3f6fa', yellow: '#b77908' })
  })
})
