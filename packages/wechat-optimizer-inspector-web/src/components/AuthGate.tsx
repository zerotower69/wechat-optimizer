import { defineComponent, ref } from 'vue'
import { useBridge } from '../state/bridge'

export default defineComponent({
  name: 'AuthGate',
  emits: ['authorized'],
  setup(_, { emit }) {
    const bridge = useBridge()
    const code = ref('')
    const busy = ref(false)

    const submit = async () => {
      if (!code.value.trim() || busy.value)
        return
      busy.value = true
      try {
        if (await bridge.authorize(code.value)) {
          code.value = ''
          emit('authorized')
        }
      }
      finally {
        busy.value = false
      }
    }

    return () => {
      const state = bridge.state
      return (
        <div class="gate-wrap">
          <div class="card">
            <h2>解锁 Inspector</h2>
            <p>Bridge 正在运行，但当前浏览器会话还没有访问令牌。输入一次性授权码即可解锁报告、源码与实时更新。</p>
            <div class="kv" style="margin-top:10px">
              <dt>Bridge</dt>
              <dd class="mono">{state.baseUrl}</dd>
              <dt>授权状态</dt>
              <dd>{state.authorization.status}</dd>
            </div>
            <div class="code-input">
              <input
                value={code.value}
                placeholder="输入授权码（如 A1B2C3D4）"
                maxlength={16}
                disabled={busy.value}
                onKeyup={(event: KeyboardEvent) => {
                  if (event.key === 'Enter')
                    void submit()
                }}
                onInput={(event: Event) => { code.value = (event.target as HTMLInputElement).value }}
              />
              <button class="btn" disabled={busy.value || !code.value.trim()} onClick={() => void submit()}>
                {busy.value ? '授权中…' : '解锁'}
              </button>
            </div>
            {state.pendingCode && <div class="pending-code">新授权码已输出到 Bridge 终端。</div>}
            {state.authError && <div class="alert error">{state.authError}</div>}
            <div class="hint">
              授权码在
              {' '}
              <span class="mono">wechat-inspector run</span>
              {' '}
              的终端输出中（约 5 分钟内有效）。
              如果找不到了，可以
              <button class="btn secondary" style="margin:0 6px" onClick={() => void bridge.requestNewCode()}>请求新授权码</button>
              ，新码只会显示在 Bridge 终端。
            </div>
          </div>
        </div>
      )
    }
  },
})
