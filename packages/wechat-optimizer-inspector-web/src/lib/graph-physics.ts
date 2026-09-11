// src/lib/graph-physics.ts
import type { GraphPreferences } from './graph-preferences'

export type PhysicsPresetName = GraphPreferences['physicsPreset']

export interface PhysicsOptions {
  solver: 'forceAtlas2Based'
  maxVelocity: number
  timestep: number
  gravitationalConstant: number
  centralGravity: number
  springConstant: number
  springLength: number
  damping: number
  avoidOverlap: number
  stabilization: { enabled: boolean, iterations: number }
}

export interface ResolvedAnimation {
  edgeFlowEnabled: boolean
  edgeFlowMode: 'focus' | 'all'
  reduceMotion: boolean
}

const PRESETS: Record<PhysicsPresetName, PhysicsOptions> = {
  'vue-devtools': {
    solver: 'forceAtlas2Based',
    maxVelocity: 146,
    timestep: 0.35,
    gravitationalConstant: -50,
    centralGravity: 0.01,
    springConstant: 0.08,
    springLength: 100,
    damping: 0.4,
    avoidOverlap: 0.3,
    stabilization: { enabled: true, iterations: 200 },
  },
  'soft': {
    solver: 'forceAtlas2Based',
    maxVelocity: 60,
    timestep: 0.4,
    gravitationalConstant: -30,
    centralGravity: 0.008,
    springConstant: 0.05,
    springLength: 120,
    damping: 0.6,
    avoidOverlap: 0.2,
    stabilization: { enabled: true, iterations: 160 },
  },
  'compact': {
    solver: 'forceAtlas2Based',
    maxVelocity: 100,
    timestep: 0.35,
    gravitationalConstant: -80,
    centralGravity: 0.02,
    springConstant: 0.12,
    springLength: 60,
    damping: 0.5,
    avoidOverlap: 0.5,
    stabilization: { enabled: true, iterations: 200 },
  },
}

export function getPhysicsOptions(preset: PhysicsPresetName): PhysicsOptions {
  const source = PRESETS[preset] ?? PRESETS['vue-devtools']
  return {
    ...source,
    stabilization: { ...source.stabilization },
  }
}

export function toVisPhysicsOptions(options: PhysicsOptions): Record<string, unknown> {
  return {
    solver: options.solver,
    maxVelocity: options.maxVelocity,
    timestep: options.timestep,
    stabilization: { ...options.stabilization, fit: false },
    forceAtlas2Based: {
      gravitationalConstant: options.gravitationalConstant,
      centralGravity: options.centralGravity,
      springConstant: options.springConstant,
      springLength: options.springLength,
      damping: options.damping,
      avoidOverlap: options.avoidOverlap,
    },
  }
}

/** prefers-reduced-motion 是运行时降级：停止物理过渡与流光，但不覆盖用户已保存的配置值。 */
export function resolveAnimation(prefs: GraphPreferences, systemPrefersReducedMotion: boolean): ResolvedAnimation {
  const reduceMotion = prefs.animation.reduceMotion || systemPrefersReducedMotion
  return {
    edgeFlowEnabled: reduceMotion ? false : prefs.animation.edgeFlowEnabled,
    edgeFlowMode: prefs.animation.edgeFlowMode,
    reduceMotion,
  }
}
