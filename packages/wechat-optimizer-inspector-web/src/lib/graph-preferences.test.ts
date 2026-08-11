// src/lib/graph-preferences.test.ts
import { describe, expect, it } from 'vitest'
import {
  clampMaxVisibleNodes,
  defaultGraphPreferences,
  deriveProjectKey,
  loadStoredPreferences,
  parseGraphPreferences,
  preferencesStorageKey,
  saveStoredPreferences,
} from './graph-preferences'

function createMemoryStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value) },
    removeItem: (key: string) => { map.delete(key) },
  }
}

describe('defaultGraphPreferences', () => {
  it('matches the spec baseline', () => {
    const prefs = defaultGraphPreferences()
    expect(prefs.version).toBe(1)
    expect(prefs.maxVisibleNodes).toBe(160)
    expect(prefs.labelVisibility).toBe('selected-hover')
    expect(prefs.physicsPreset).toBe('vue-devtools')
    expect(prefs.animation).toEqual({ edgeFlowEnabled: true, edgeFlowMode: 'focus', edgeFlowSpeed: 1, edgeFlowCount: 1, reduceMotion: false })
    expect(prefs.palette.locatedCore).toBe('#F6C453')
    expect(prefs.palette.locatedGlow).toBe('#D99A2B')
  })
})

describe('clampMaxVisibleNodes', () => {
  it('clamps into 20-500 integers', () => {
    expect(clampMaxVisibleNodes(19)).toBe(20)
    expect(clampMaxVisibleNodes(501)).toBe(500)
    expect(clampMaxVisibleNodes(200.9)).toBe(200)
    expect(clampMaxVisibleNodes('nope')).toBe(160)
    expect(clampMaxVisibleNodes(Number.NaN)).toBe(160)
  })
})

describe('parseGraphPreferences', () => {
  it('merges valid fields over defaults', () => {
    const parsed = parseGraphPreferences({ version: 1, maxVisibleNodes: 300, animation: { edgeFlowMode: 'all' } })
    expect(parsed.maxVisibleNodes).toBe(300)
    expect(parsed.animation.edgeFlowMode).toBe('all')
    expect(parsed.animation.edgeFlowSpeed).toBe(1)
    expect(parsed.animation.edgeFlowCount).toBe(1)
    expect(parsed.animation.edgeFlowEnabled).toBe(true)
    expect(parsed.labelVisibility).toBe('selected-hover')
  })

  it('falls back per field on invalid values', () => {
    const parsed = parseGraphPreferences({ version: 1, maxVisibleNodes: 99999, labelVisibility: 'bogus', physicsPreset: 'nope' })
    expect(parsed.maxVisibleNodes).toBe(500)
    expect(parsed.labelVisibility).toBe('selected-hover')
    expect(parsed.physicsPreset).toBe('vue-devtools')
  })

  it('falls back entirely on incompatible versions or garbage', () => {
    expect(parseGraphPreferences({ version: 2 })).toEqual(defaultGraphPreferences())
    expect(parseGraphPreferences(null)).toEqual(defaultGraphPreferences())
    expect(parseGraphPreferences('corrupt')).toEqual(defaultGraphPreferences())
  })
})

describe('storage isolation', () => {
  it('stores preferences per project key', () => {
    const storage = createMemoryStorage()
    const prefs = defaultGraphPreferences()
    prefs.maxVisibleNodes = 240
    expect(saveStoredPreferences(storage, 'demo@1.0.0', prefs)).toBe(true)
    expect(loadStoredPreferences(storage, 'demo@1.0.0').maxVisibleNodes).toBe(240)
    expect(loadStoredPreferences(storage, 'other@2.0.0')).toEqual(defaultGraphPreferences())
  })

  it('recovers from corrupted payloads without touching other keys', () => {
    const storage = createMemoryStorage()
    storage.setItem(preferencesStorageKey('demo@1.0.0'), '{oops')
    storage.setItem('unrelated', 'keep')
    expect(loadStoredPreferences(storage, 'demo@1.0.0')).toEqual(defaultGraphPreferences())
    expect(storage.getItem('unrelated')).toBe('keep')
  })
})

describe('deriveProjectKey', () => {
  it('uses manifest project name and version', () => {
    expect(deriveProjectKey({ project: { name: 'psy-sdk', version: '1.2.3' } })).toBe('psy-sdk@1.2.3')
  })

  it('sanitizes unsafe characters', () => {
    expect(deriveProjectKey({ project: { name: 'a/b c', version: '1 0' } })).toBe('a_b_c@1_0')
  })

  it('falls back to default without a usable name', () => {
    expect(deriveProjectKey(undefined)).toBe('default')
    expect(deriveProjectKey({ project: {} })).toBe('default')
  })
})
