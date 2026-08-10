// src/lib/graph-settings-draft.ts
import type { GraphPreferences } from './graph-preferences'
import { toRaw } from 'vue'
import { clampMaxVisibleNodes, defaultGraphPreferences, HIGH_LOAD_NODE_THRESHOLD } from './graph-preferences'

export type SettingsTab = 'graph' | 'animation' | 'appearance'

export interface SettingsDraft {
  base: GraphPreferences
  draft: GraphPreferences
}

export function createSettingsDraft(prefs: GraphPreferences): SettingsDraft {
  const raw = toRaw(prefs)
  return { base: structuredClone(raw), draft: structuredClone(raw) }
}

export function isDraftDirty(settings: SettingsDraft): boolean {
  return JSON.stringify(settings.base) !== JSON.stringify(settings.draft)
}

export function restoreTabDefaults(settings: SettingsDraft, tab: SettingsTab): SettingsDraft {
  const defaults = defaultGraphPreferences()
  const draft = structuredClone(toRaw(settings.draft))
  if (tab === 'graph') {
    draft.maxVisibleNodes = defaults.maxVisibleNodes
    draft.labelVisibility = defaults.labelVisibility
    draft.physicsPreset = defaults.physicsPreset
  }
  if (tab === 'animation')
    draft.animation = { ...defaults.animation }
  if (tab === 'appearance')
    draft.palette = { ...defaults.palette }
  return { base: settings.base, draft }
}

export function restoreAllDefaults(settings: SettingsDraft): SettingsDraft {
  return { base: settings.base, draft: defaultGraphPreferences() }
}

export function commitDraft(settings: SettingsDraft): GraphPreferences {
  const draft = structuredClone(toRaw(settings.draft))
  draft.maxVisibleNodes = clampMaxVisibleNodes(draft.maxVisibleNodes)
  return draft
}

export function maxNodesWarning(prefs: GraphPreferences): string | undefined {
  return prefs.maxVisibleNodes > HIGH_LOAD_NODE_THRESHOLD ? 'high-load' : undefined
}
