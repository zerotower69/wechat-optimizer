// src/lib/graph-preferences.ts
export interface GraphAnimationPreferences {
  edgeFlowEnabled: boolean
  edgeFlowMode: 'focus' | 'all'
  edgeFlowSpeed: 1 | 2 | 3 | 4 | 5
  edgeFlowCount: 1 | 2 | 3 | 4 | 5
  reduceMotion: boolean
}

export interface GraphPalettePreferences {
  source: string
  npm: string
  chunk: string
  virtual: string
  asset: string
  unresolved: string
  pinned: string
  locatedCore: string
  locatedGlow: string
}

export interface GraphPreferences {
  version: 1
  maxVisibleNodes: number
  labelVisibility: 'selected-hover' | 'always' | 'never'
  physicsPreset: 'vue-devtools' | 'soft' | 'compact'
  animation: GraphAnimationPreferences
  palette: GraphPalettePreferences
}

export interface KeyValueStorage {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
}

export const MAX_VISIBLE_NODES_MIN = 20
export const MAX_VISIBLE_NODES_MAX = 500
export const HIGH_LOAD_NODE_THRESHOLD = 200

const LABEL_VISIBILITIES = ['selected-hover', 'always', 'never'] as const
const PHYSICS_PRESETS = ['vue-devtools', 'soft', 'compact'] as const
const EDGE_FLOW_MODES = ['focus', 'all'] as const
const EDGE_FLOW_LEVELS = [1, 2, 3, 4, 5] as const
const PALETTE_KEYS = ['source', 'npm', 'chunk', 'virtual', 'asset', 'unresolved', 'pinned', 'locatedCore', 'locatedGlow'] as const

export function defaultGraphPreferences(): GraphPreferences {
  return {
    version: 1,
    maxVisibleNodes: 160,
    labelVisibility: 'selected-hover',
    physicsPreset: 'vue-devtools',
    animation: { edgeFlowEnabled: true, edgeFlowMode: 'focus', edgeFlowSpeed: 1, edgeFlowCount: 1, reduceMotion: false },
    palette: {
      source: '#5AA7FF',
      npm: '#E57373',
      chunk: '#B48CFF',
      virtual: '#9AA7B4',
      asset: '#F0A05A',
      unresolved: '#8B98A5',
      pinned: '#4BD28A',
      locatedCore: '#F6C453',
      locatedGlow: '#D99A2B',
    },
  }
}

export function clampMaxVisibleNodes(value: unknown): number {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : Number.NaN
  if (Number.isNaN(numeric))
    return defaultGraphPreferences().maxVisibleNodes
  return Math.min(MAX_VISIBLE_NODES_MAX, Math.max(MAX_VISIBLE_NODES_MIN, numeric))
}

export function parseGraphPreferences(raw: unknown): GraphPreferences {
  const defaults = defaultGraphPreferences()
  if (!raw || typeof raw !== 'object')
    return defaults
  const record = raw as Record<string, unknown>
  if (record.version !== 1)
    return defaults
  const prefs = defaults
  prefs.maxVisibleNodes = clampMaxVisibleNodes(record.maxVisibleNodes)
  if (typeof record.labelVisibility === 'string' && (LABEL_VISIBILITIES as readonly string[]).includes(record.labelVisibility))
    prefs.labelVisibility = record.labelVisibility as GraphPreferences['labelVisibility']
  if (typeof record.physicsPreset === 'string' && (PHYSICS_PRESETS as readonly string[]).includes(record.physicsPreset))
    prefs.physicsPreset = record.physicsPreset as GraphPreferences['physicsPreset']
  prefs.animation = parseAnimation(record.animation, defaults.animation)
  prefs.palette = parsePalette(record.palette, defaults.palette)
  return prefs
}

export function preferencesStorageKey(projectKey: string): string {
  return `zero.inspector.graph-preferences.v1.${projectKey || 'default'}`
}

export function loadStoredPreferences(storage: KeyValueStorage, projectKey: string): GraphPreferences {
  try {
    const raw = storage.getItem(preferencesStorageKey(projectKey))
    if (!raw)
      return defaultGraphPreferences()
    return parseGraphPreferences(JSON.parse(raw))
  }
  catch {
    return defaultGraphPreferences()
  }
}

export function saveStoredPreferences(storage: KeyValueStorage, projectKey: string, prefs: GraphPreferences): boolean {
  try {
    storage.setItem(preferencesStorageKey(projectKey), JSON.stringify(prefs))
    return true
  }
  catch {
    return false
  }
}

/** 从 Bridge manifest 派生不透明项目 Key，用于 localStorage 隔离。 */
export function deriveProjectKey(manifest: unknown): string {
  const project = (manifest as { project?: { name?: unknown, version?: unknown } } | undefined)?.project
  const name = typeof project?.name === 'string' && project.name.trim() !== '' ? project.name.trim() : ''
  if (!name)
    return 'default'
  const version = typeof project?.version === 'string' ? project.version.trim() : ''
  return `${name}@${version}`.replace(/[^\w@.-]/g, '_')
}

function parseAnimation(raw: unknown, defaults: GraphAnimationPreferences): GraphAnimationPreferences {
  const animation = { ...defaults }
  if (!raw || typeof raw !== 'object')
    return animation
  const record = raw as Record<string, unknown>
  if (typeof record.edgeFlowEnabled === 'boolean')
    animation.edgeFlowEnabled = record.edgeFlowEnabled
  if (typeof record.edgeFlowMode === 'string' && (EDGE_FLOW_MODES as readonly string[]).includes(record.edgeFlowMode))
    animation.edgeFlowMode = record.edgeFlowMode as GraphAnimationPreferences['edgeFlowMode']
  if (typeof record.edgeFlowSpeed === 'number' && (EDGE_FLOW_LEVELS as readonly number[]).includes(record.edgeFlowSpeed))
    animation.edgeFlowSpeed = record.edgeFlowSpeed as GraphAnimationPreferences['edgeFlowSpeed']
  if (typeof record.edgeFlowCount === 'number' && (EDGE_FLOW_LEVELS as readonly number[]).includes(record.edgeFlowCount))
    animation.edgeFlowCount = record.edgeFlowCount as GraphAnimationPreferences['edgeFlowCount']
  if (typeof record.reduceMotion === 'boolean')
    animation.reduceMotion = record.reduceMotion
  return animation
}

function parsePalette(raw: unknown, defaults: GraphPalettePreferences): GraphPalettePreferences {
  const palette = { ...defaults }
  if (!raw || typeof raw !== 'object')
    return palette
  const record = raw as Record<string, unknown>
  for (const key of PALETTE_KEYS) {
    const value = record[key]
    if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value))
      palette[key] = value.toUpperCase()
  }
  return palette
}
