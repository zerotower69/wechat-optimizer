// src/lib/graph-settings-draft.test.ts
import { describe, expect, it } from 'vitest'
import { reactive } from 'vue'
import { defaultGraphPreferences } from './graph-preferences'
import {
  commitDraft,
  createSettingsDraft,
  isDraftDirty,
  maxNodesWarning,
  restoreAllDefaults,
  restoreTabDefaults,
} from './graph-settings-draft'

function modifiedPrefs() {
  const prefs = defaultGraphPreferences()
  prefs.maxVisibleNodes = 300
  prefs.animation.edgeFlowMode = 'all'
  prefs.palette.npm = '#123456'
  return prefs
}

describe('createSettingsDraft / isDraftDirty', () => {
  it('starts clean from saved preferences', () => {
    const settings = createSettingsDraft(modifiedPrefs())
    expect(isDraftDirty(settings)).toBe(false)
    expect(settings.draft.maxVisibleNodes).toBe(300)
  })

  it('detects edits against the saved base', () => {
    const settings = createSettingsDraft(modifiedPrefs())
    const edited = { ...settings, draft: { ...settings.draft, maxVisibleNodes: 200 } }
    expect(isDraftDirty(edited)).toBe(true)
  })
})

describe('restoreTabDefaults', () => {
  it('restores only the fields of the current tab', () => {
    let settings = createSettingsDraft(modifiedPrefs())
    settings = restoreTabDefaults(settings, 'graph')
    expect(settings.draft.maxVisibleNodes).toBe(160)
    expect(settings.draft.animation.edgeFlowMode).toBe('all')
    expect(settings.draft.palette.npm).toBe('#123456')
    settings = restoreTabDefaults(settings, 'animation')
    expect(settings.draft.animation.edgeFlowMode).toBe('focus')
    expect(settings.draft.palette.npm).toBe('#123456')
    settings = restoreTabDefaults(settings, 'appearance')
    expect(settings.draft.palette.npm).toBe(defaultGraphPreferences().palette.npm)
  })
})

describe('restoreAllDefaults', () => {
  it('replaces the entire draft with defaults but keeps the saved base', () => {
    let settings = createSettingsDraft(modifiedPrefs())
    settings = restoreAllDefaults(settings)
    expect(settings.draft).toEqual(defaultGraphPreferences())
    expect(settings.base.maxVisibleNodes).toBe(300)
    expect(isDraftDirty(settings)).toBe(true)
  })
})

describe('commitDraft', () => {
  it('clamps maxVisibleNodes before saving', () => {
    let settings = createSettingsDraft(defaultGraphPreferences())
    settings = { ...settings, draft: { ...settings.draft, maxVisibleNodes: 5 } }
    expect(commitDraft(settings).maxVisibleNodes).toBe(20)
  })
})

describe('maxNodesWarning', () => {
  it('warns above the high-load threshold only', () => {
    const prefs = defaultGraphPreferences()
    prefs.maxVisibleNodes = 200
    expect(maxNodesWarning(prefs)).toBeUndefined()
    prefs.maxVisibleNodes = 201
    expect(maxNodesWarning(prefs)).toBe('high-load')
  })
})

describe('reactive proxy tolerance', () => {
  it('accepts reactive preferences and settings without DataCloneError', () => {
    const settings = createSettingsDraft(reactive(modifiedPrefs()))
    expect(isDraftDirty(settings)).toBe(false)
    expect(settings.draft.palette.npm).toBe('#123456')
    const restored = restoreTabDefaults(reactive(settings), 'graph')
    expect(restored.draft.maxVisibleNodes).toBe(160)
    expect(commitDraft(reactive(settings)).maxVisibleNodes).toBe(300)
  })
})
