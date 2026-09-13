import { describe, expect, it } from 'vitest'
import { isAuthorizedBridgeReady, mcpStateFromEvent, resolveBrowserAuthorization, resolveConnectedPhase } from './bridge'

describe('bridge authorization state', () => {
  it('keeps an unauthorized connection behind the authorization gate', () => {
    expect(resolveConnectedPhase({ status: 'pending' })).toBe('gate')
    expect(resolveConnectedPhase({ status: 'revoked' })).toBe('gate')
  })

  it('does not trust a server authorization without a browser session token', () => {
    expect(resolveBrowserAuthorization({ status: 'authorized', expiresAt: 123 }, false)).toEqual({ status: 'revoked' })
    expect(resolveBrowserAuthorization({ status: 'authorized', expiresAt: 123 }, true)).toEqual({ status: 'authorized', expiresAt: 123 })
  })

  it('accepts an explicitly disabled authorization gate without a browser session token', () => {
    expect(resolveBrowserAuthorization({ status: 'authorized', required: false }, false)).toEqual({ status: 'authorized', required: false })
  })

  it('only refreshes protected analysis state after authorization', () => {
    expect(isAuthorizedBridgeReady('ready', { status: 'authorized' })).toBe(true)
    expect(isAuthorizedBridgeReady('ready', { status: 'pending' })).toBe(false)
    expect(isAuthorizedBridgeReady('gate', { status: 'authorized' })).toBe(false)
  })
})

describe('mCP heartbeat state', () => {
  it('extracts valid MCP status updates from live events', () => {
    expect(mcpStateFromEvent({ type: 'mcp.status.changed', mcp: { status: 'available', lastSeenAt: 123 } })).toEqual({ status: 'available', lastSeenAt: 123 })
    expect(mcpStateFromEvent({ type: 'analysis.started' })).toBeUndefined()
    expect(mcpStateFromEvent({ type: 'mcp.status.changed', mcp: { status: 'unknown' } })).toBeUndefined()
  })
})
