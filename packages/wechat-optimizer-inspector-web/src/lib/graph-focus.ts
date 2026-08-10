// src/lib/graph-focus.ts
import { shallowRef } from 'vue'

export interface GraphFocusState {
  pinnedNodeId: string
  locatedNodeId: string
  focusedNodeId: string
  hoveredNodeId: string
}

export type GraphFocusEvent
  = | { type: 'pin', nodeId: string }
    | { type: 'locate', nodeId: string }
    | { type: 'focus', nodeId: string }
    | { type: 'hover', nodeId: string }
    | { type: 'clear-hover' }
    | { type: 'clear-located' }
    | { type: 'clear-focus' }
    | { type: 'reset' }

export const EMPTY_FOCUS_STATE: GraphFocusState = Object.freeze({
  pinnedNodeId: '',
  locatedNodeId: '',
  focusedNodeId: '',
  hoveredNodeId: '',
})

/**
 * 固定选择、关系定位、显式聚焦和悬停是相互独立的状态，
 * 不复用同一个 selectedNodeId，避免定位意外替换右侧上下文。
 */
export function graphFocusReducer(state: GraphFocusState, event: GraphFocusEvent): GraphFocusState {
  switch (event.type) {
    case 'pin':
      return { ...state, pinnedNodeId: event.nodeId, locatedNodeId: '' }
    case 'locate':
      return { ...state, locatedNodeId: event.nodeId }
    case 'focus':
      return { ...state, focusedNodeId: event.nodeId, locatedNodeId: '' }
    case 'hover':
      return { ...state, hoveredNodeId: event.nodeId }
    case 'clear-hover':
      return { ...state, hoveredNodeId: '' }
    case 'clear-located':
      return { ...state, locatedNodeId: '' }
    case 'clear-focus':
      return { ...state, focusedNodeId: '' }
    case 'reset':
      return { ...EMPTY_FOCUS_STATE }
    default:
      return state
  }
}

export function createGraphFocusController(initial: GraphFocusState = { ...EMPTY_FOCUS_STATE }) {
  const state = shallowRef(initial)
  function dispatch(event: GraphFocusEvent): void {
    state.value = graphFocusReducer(state.value, event)
  }
  return { state, dispatch }
}
