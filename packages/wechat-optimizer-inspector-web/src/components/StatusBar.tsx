import type { BridgePhase } from '../state/bridge'
import { Moon, Sun } from '@lucide/vue'
import { defineComponent } from 'vue'
import { RouterLink } from 'vue-router'
import { formatTime } from '../lib/format'
import { hasUnlockedAnalysis, useAnalysis } from '../state/analysis'
import { useBridge } from '../state/bridge'
import { useTheme } from '../state/theme'
import McpServiceStatus from './McpServiceStatus'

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
    const analysis = useAnalysis()
    const appTheme = useTheme()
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
          {authorized && (
            <nav>
              {hasUnlockedAnalysis(analysis.state.status) && <RouterLink to="/">总览</RouterLink>}
              {hasUnlockedAnalysis(analysis.state.status) && <RouterLink to="/analysis">Graph 分析</RouterLink>}
              <RouterLink to="/dependencies">依赖管理</RouterLink>
              <RouterLink to="/settings">构建配置</RouterLink>
            </nav>
          )}
          <span class="spacer" />
          <button class="theme-toggle" type="button" title={appTheme.theme.value === 'dark' ? '切换亮色主题' : '切换暗黑主题'} aria-label={appTheme.theme.value === 'dark' ? '切换亮色主题' : '切换暗黑主题'} onClick={appTheme.toggleTheme}>
            {appTheme.theme.value === 'dark' ? <Sun size={14} aria-hidden="true" /> : <Moon size={14} aria-hidden="true" />}
          </button>
          <span class="meta">
            {state.lastLiveAt
              ? (
                  <span class="live-flash" title={`第 ${state.liveCount} 次实时更新`}>
                    实时 ·
                    {formatTime(state.lastLiveAt)}
                  </span>
                )
              : <span>实时监听中</span>}
            <McpServiceStatus state={state.mcp} endpoint={`${state.baseUrl}/mcp`} />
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
