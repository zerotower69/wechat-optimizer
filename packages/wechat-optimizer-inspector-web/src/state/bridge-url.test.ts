import { describe, expect, it } from 'vitest'
import { normalizeBridgeUrl } from './bridge'

describe('normalizeBridgeUrl', () => {
  it('normalizes an HTTP Bridge origin', () => {
    expect(normalizeBridgeUrl(' http://127.0.0.1:4173/ ')).toBe('http://127.0.0.1:4173')
  })

  it('rejects non-HTTP protocols and paths', () => {
    expect(() => normalizeBridgeUrl('javascript:alert(1)')).toThrow('HTTP')
    expect(() => normalizeBridgeUrl('http://127.0.0.1:4173/api')).toThrow('Origin')
  })
})
