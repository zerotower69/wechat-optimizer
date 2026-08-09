import { describe, expect, it } from 'vitest'

process.env.VITE_ROOT_DIR = process.cwd()
process.env.UNI_INPUT_DIR = process.cwd()
process.env.UNI_OUTPUT_DIR = process.cwd()

describe('public package API', () => {
  it('exports the plugin and strategy factory', () => {
    return import('./index').then(({ default: Optimization, createStrategy }) => {
      expect(typeof Optimization).toBe('function')
      expect(typeof createStrategy).toBe('function')
    })
  })

  it('does not execute optimization when enabled is false', () => {
    return import('./index').then(({ default: Optimization }) => {
      expect(Optimization({ enabled: false })).toEqual([])
    })
  })
})
