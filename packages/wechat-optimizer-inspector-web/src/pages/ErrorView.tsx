import { formatErrorDiagnostic } from '@kaitow/wechat-optimizer-inspector/client'
import { defineComponent, ref } from 'vue'
import { useBridge } from '../state/bridge'

const KIND_HINTS: Record<string, string> = {
  'connection-refused': 'Bridge 没有在监听。请先在项目目录运行：npx wechat-inspector run --project-root <小程序工程路径>',
  'network': '网络层无法到达 Bridge，检查 host/port 是否被占用或防火墙拦截。',
  'unauthorized': '授权已失效，请重新输入授权码。',
  'protocol': 'Bridge 协议不匹配，请升级 workspace 中的 bridge 与 inspector 包到相同版本。',
  'bridge-error': 'Bridge 返回了错误响应，查看下方诊断信息。',
}

export default defineComponent({
  name: 'ErrorView',
  setup() {
    const bridge = useBridge()
    const baseUrl = ref(bridge.state.baseUrl)
    const addressError = ref('')
    const copied = ref(false)
    return () => {
      const state = bridge.state
      const routeError = state.error ?? { kind: 'network' as const, message: 'Bridge 连接失败。' }
      return (
        <div class="gate-wrap">
          <div class="card">
            <h2>无法连接 Bridge</h2>
            <p>{KIND_HINTS[routeError.kind] ?? '发生未知错误。'}</p>
            <div class="alert error">{routeError.message}</div>
            <pre class="mono" style="margin-top:12px;color:var(--text-dim);white-space:pre-wrap;font-size:12px">
              {formatErrorDiagnostic(routeError, state.baseUrl)}
            </pre>
            <div class="code-input">
              <input
                value={baseUrl.value}
                placeholder="http://127.0.0.1:4173"
                onInput={(event: Event) => { baseUrl.value = (event.target as HTMLInputElement).value }}
              />
              <button
                class="btn"
                onClick={() => {
                  addressError.value = ''
                  void bridge.setBaseUrl(baseUrl.value).catch((error) => {
                    addressError.value = error instanceof Error ? error.message : 'Bridge 地址无效。'
                  })
                }}
              >
                连接此 Bridge
              </button>
            </div>
            {addressError.value && <div class="alert error">{addressError.value}</div>}
            <div style="margin-top:14px;display:flex;gap:8px">
              <button class="btn" onClick={() => void bridge.retry()}>重试连接</button>
              <button
                class="btn secondary"
                onClick={() => {
                  void navigator.clipboard.writeText(formatErrorDiagnostic(routeError, state.baseUrl)).then(() => {
                    copied.value = true
                    setTimeout(() => {
                      copied.value = false
                    }, 1_500)
                  })
                }}
              >
                {copied.value ? '已复制' : '复制诊断'}
              </button>
              <button class="btn secondary" onClick={() => window.location.assign('/')}>回到首页</button>
            </div>
          </div>
        </div>
      )
    }
  },
})
