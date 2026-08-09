import type { BridgePhase } from '../state/bridge'
import { defineComponent } from 'vue'
import { RouterLink } from 'vue-router'
import { formatTime } from '../lib/format'
import { useBridge } from '../state/bridge'

function connectionMeta(phase: BridgePhase, connection: string): { label: string, dot: string } {
  if (phase === 'ready' && connection === 'connected')
    return { label: '已连接', dot: 'ok' }
  if (phase === 'connecting' || connection === 'connecting')
    return { label: '连接中…', dot: 'warn' }
  if (connection === 'reconnecting')
    return { label: '重连中…', dot: 'warn' }
  if (phase === 'gate')
    return { label: '待授权', dot: 'warn' }
  if (phase === 'failed' || connection === 'failed')
    return { label: '连接失败', dot: 'error' }
  return { label: '未连接', dot: 'idle' }
}

export default defineComponent({
  name: 'StatusBar',
  setup() {
    const bridge = useBridge()
    return () => {
      const state = bridge.state
      const meta = connectionMeta(state.phase, state.connection)
      const authorized = state.authorization.status === 'authorized'
      return (
        <header class="status-bar">
          <span class="brand">
            <i>⌘</i>
            <span>
              WeChat Optimizer Inspector
              <small>dependency & package placement explorer</small>
            </span>
          </span>
          <nav>
            <RouterLink to="/">总览</RouterLink>
            <RouterLink to="/analysis">Graph 分析</RouterLink>
          </nav>
          <span class="spacer" />
          <span class="meta">
            {state.lastLiveAt
              ? (
                  <span class="live-flash" title={`第 ${state.liveCount} 次实时更新`}>
                    实时 ·
                    {formatTime(state.lastLiveAt)}
                  </span>
                )
              : <span>实时监听中</span>}
            <span>
              <span class={`dot ${authorized ? 'ok' : 'warn'}`} />
              {authorized ? `已授权 ${formatTime(state.authorization.expiresAt)} 到期` : `授权 ${state.authorization.status}`}
            </span>
            <span>
              <span class={`dot ${meta.dot}`} />
              {meta.label}
            </span>
          </span>
        </header>
      )
    }
  },
})
