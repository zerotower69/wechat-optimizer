// src/lib/graph-physics.test.ts
import { describe, expect, it } from 'vitest'
import { getPhysicsOptions, resolveAnimation, toVisPhysicsOptions } from './graph-physics'
import { defaultGraphPreferences } from './graph-preferences'

describe('getPhysicsOptions', () => {
  it('uses the Vue DevTools baseline for vue-devtools preset', () => {
    const options = getPhysicsOptions('vue-devtools')
    expect(options.solver).toBe('forceAtlas2Based')
    expect(options.maxVelocity).toBe(146)
    expect(options.timestep).toBe(0.35)
    expect(options.stabilization).toEqual({ enabled: true, iterations: 200 })
  })

  it('returns distinct copies so callers cannot mutate presets', () => {
    const first = getPhysicsOptions('soft')
    first.maxVelocity = 1
    expect(getPhysicsOptions('soft').maxVelocity).not.toBe(1)
  })

  it('falls back to the baseline for unknown presets', () => {
    expect(getPhysicsOptions('bogus' as never).solver).toBe('forceAtlas2Based')
  })
})

describe('toVisPhysicsOptions', () => {
  it('maps into the vis-network solver shape', () => {
    const vis = toVisPhysicsOptions(getPhysicsOptions('vue-devtools'))
    expect(vis.solver).toBe('forceAtlas2Based')
    expect(vis.maxVelocity).toBe(146)
    expect(vis.timestep).toBe(0.35)
    expect(vis.stabilization).toEqual({ enabled: true, iterations: 200, fit: false })
    expect(vis.forceAtlas2Based).toMatchObject({ gravitationalConstant: -50, springLength: 100 })
  })
})

describe('resolveAnimation', () => {
  it('keeps user preferences intact under normal motion', () => {
    const prefs = defaultGraphPreferences()
    expect(resolveAnimation(prefs, false)).toEqual({ edgeFlowEnabled: true, edgeFlowMode: 'focus', reduceMotion: false })
  })

  it('disables flow at runtime without mutating saved preferences', () => {
    const prefs = defaultGraphPreferences()
    const resolved = resolveAnimation(prefs, true)
    expect(resolved).toEqual({ edgeFlowEnabled: false, edgeFlowMode: 'focus', reduceMotion: true })
    expect(prefs.animation.edgeFlowEnabled).toBe(true)
  })

  it('honors the stored reduceMotion flag as well', () => {
    const prefs = defaultGraphPreferences()
    prefs.animation.reduceMotion = true
    expect(resolveAnimation(prefs, false).reduceMotion).toBe(true)
  })
})
