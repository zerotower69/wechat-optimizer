// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import McpServiceStatus from './McpServiceStatus'

describe('mcpServiceStatus', () => {
  const writeText = vi.fn()

  beforeEach(() => {
    writeText.mockReset()
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  })

  it.each([
    ['available', 'MCP 已开启 · 可用', 'ok'],
    ['stale', 'MCP 心跳超时', 'warn'],
    ['offline', 'MCP 未开启', 'idle'],
  ] as const)('renders %s heartbeat state', (status, label, dot) => {
    const wrapper = mount(McpServiceStatus, { props: { state: { status }, endpoint: 'http://127.0.0.1:4173/mcp' } })
    expect(wrapper.text()).toContain(label)
    expect(wrapper.get('.dot').classes()).toContain(dot)
    expect(wrapper.attributes('data-mcp-status')).toBe(status)
  })

  it('copies the MCP endpoint for AI clients', async () => {
    const wrapper = mount(McpServiceStatus, { props: { state: { status: 'available' }, endpoint: 'http://127.0.0.1:4173/mcp' } })
    await wrapper.get('button').trigger('click')
    expect(writeText).toHaveBeenCalledWith('http://127.0.0.1:4173/mcp')
    expect(wrapper.text()).toContain('已复制')
  })
})
