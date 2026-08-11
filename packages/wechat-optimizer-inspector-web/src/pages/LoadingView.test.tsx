// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import LoadingView from './LoadingView'

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  state: {
    status: 'running',
    originalTarget: '/',
    task: { status: 'running', states: ['detect'] },
    report: undefined,
    logs: [],
  } as Record<string, any>,
  refresh: vi.fn(async () => 'running'),
  retry: vi.fn(async () => 'running'),
}))

vi.mock('vue-router', () => ({ useRouter: () => ({ push: mocks.push }) }))
vi.mock('../state/bridge', () => ({ useBridge: () => ({ ensureApp: () => ({ client: {} }) }) }))
vi.mock('../state/analysis', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../state/analysis')>()
  return {
    ...actual,
    useAnalysis: () => ({ state: mocks.state, refresh: mocks.refresh, retry: mocks.retry }),
  }
})

afterEach(() => {
  mocks.push.mockReset()
  mocks.refresh.mockReset()
  mocks.retry.mockReset()
})

describe('loadingView', () => {
  it('does not show the overview action while analysis is running', () => {
    mocks.state.status = 'running'
    mocks.state.task = { status: 'running', states: ['detect', 'build:baseline'] }
    mocks.refresh.mockResolvedValue('running')
    const wrapper = mount(LoadingView)

    expect(wrapper.find('[data-action="view-overview"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('stays on the page and navigates to overview only after clicking the completed action', async () => {
    mocks.state.status = 'fresh'
    mocks.state.task = { status: 'succeeded', states: ['publish'] }
    mocks.refresh.mockResolvedValue('fresh')
    const wrapper = mount(LoadingView)
    await flushPromises()

    expect(mocks.push).not.toHaveBeenCalled()
    const action = wrapper.get('[data-action="view-overview"]')
    expect(action.text()).toBe('查看总览')
    await action.trigger('click')
    expect(mocks.push).toHaveBeenCalledWith('/')
    wrapper.unmount()
  })
})
