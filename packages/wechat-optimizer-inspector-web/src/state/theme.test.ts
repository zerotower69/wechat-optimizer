// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { initializeTheme, setTheme, toggleTheme, useTheme } from './theme'

describe('application theme', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })))
  })

  it('uses the system preference when no theme was saved', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })))
    expect(initializeTheme()).toBe('light')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.documentElement.style.colorScheme).toBe('light')
  })

  it('persists and restores an explicit theme', () => {
    setTheme('light')
    expect(localStorage.getItem('wechat-inspector.theme')).toBe('light')
    setTheme('dark')
    expect(initializeTheme()).toBe('dark')
  })

  it('toggles between light and dark themes', () => {
    setTheme('dark')
    toggleTheme()
    expect(useTheme().theme.value).toBe('light')
    expect(document.documentElement.dataset.theme).toBe('light')
  })
})
