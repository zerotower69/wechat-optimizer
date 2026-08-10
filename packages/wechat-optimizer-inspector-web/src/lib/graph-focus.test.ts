// src/lib/graph-focus.test.ts
import { describe, expect, it } from 'vitest'
import { createGraphFocusController, EMPTY_FOCUS_STATE, graphFocusReducer } from './graph-focus'

describe('graphFocusReducer', () => {
  it('pins a node and clears any stale located target', () => {
    const state = graphFocusReducer({ ...EMPTY_FOCUS_STATE, locatedNodeId: 'old' }, { type: 'pin', nodeId: 'a' })
    expect(state.pinnedNodeId).toBe('a')
    expect(state.locatedNodeId).toBe('')
  })

  it('locates without replacing the pinned node', () => {
    const state = graphFocusReducer({ ...EMPTY_FOCUS_STATE, pinnedNodeId: 'a' }, { type: 'locate', nodeId: 'b' })
    expect(state.pinnedNodeId).toBe('a')
    expect(state.locatedNodeId).toBe('b')
  })

  it('updates focusedNodeId only through explicit focus events and clears located', () => {
    let state = graphFocusReducer({ ...EMPTY_FOCUS_STATE, locatedNodeId: 'b' }, { type: 'focus', nodeId: 'c' })
    expect(state.focusedNodeId).toBe('c')
    expect(state.locatedNodeId).toBe('')
    state = graphFocusReducer(state, { type: 'pin', nodeId: 'd' })
    expect(state.focusedNodeId).toBe('c')
  })

  it('tracks hover without touching pinned, located or focused', () => {
    const initial = { pinnedNodeId: 'a', locatedNodeId: 'b', focusedNodeId: 'c', hoveredNodeId: '' }
    const hovered = graphFocusReducer(initial, { type: 'hover', nodeId: 'x' })
    expect(hovered).toEqual({ pinnedNodeId: 'a', locatedNodeId: 'b', focusedNodeId: 'c', hoveredNodeId: 'x' })
    const cleared = graphFocusReducer(hovered, { type: 'clear-hover' })
    expect(cleared.hoveredNodeId).toBe('')
    expect(cleared.pinnedNodeId).toBe('a')
  })

  it('supports clearing located, focus and resetting everything', () => {
    const full = { pinnedNodeId: 'a', locatedNodeId: 'b', focusedNodeId: 'c', hoveredNodeId: 'd' }
    expect(graphFocusReducer(full, { type: 'clear-located' }).locatedNodeId).toBe('')
    expect(graphFocusReducer(full, { type: 'clear-focus' }).focusedNodeId).toBe('')
    expect(graphFocusReducer(full, { type: 'reset' })).toEqual(EMPTY_FOCUS_STATE)
  })
})

describe('createGraphFocusController', () => {
  it('applies events to reactive state', () => {
    const controller = createGraphFocusController()
    controller.dispatch({ type: 'pin', nodeId: 'a' })
    controller.dispatch({ type: 'locate', nodeId: 'b' })
    expect(controller.state.value.pinnedNodeId).toBe('a')
    expect(controller.state.value.locatedNodeId).toBe('b')
  })
})
