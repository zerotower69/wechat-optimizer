import type { McpHeartbeatState } from '@kaitow/wechat-optimizer-inspector/client'
import type { PropType } from 'vue'
import { Check, Copy } from '@lucide/vue'
import { defineComponent, onBeforeUnmount, ref } from 'vue'

function statusMeta(status: McpHeartbeatState['status']): { label: string, dot: string } {
  if (status === 'available')
    return { label: 'MCP 已开启 · 可用', dot: 'ok' }
  if (status === 'stale')
    return { label: 'MCP 心跳超时', dot: 'warn' }
  return { label: 'MCP 未开启', dot: 'idle' }
}

export default defineComponent({
  name: 'McpServiceStatus',
  props: {
    state: { type: Object as PropType<McpHeartbeatState>, required: true },
    endpoint: { type: String, required: true },
  },
  setup(props) {
    const copied = ref(false)
    let resetTimer = 0
    const copyEndpoint = async () => {
      await navigator.clipboard.writeText(props.endpoint)
      copied.value = true
      window.clearTimeout(resetTimer)
      resetTimer = window.setTimeout(() => copied.value = false, 1600)
    }
    onBeforeUnmount(() => window.clearTimeout(resetTimer))

    return () => {
      const meta = statusMeta(props.state.status)
      return (
        <span class="mcp-service" data-mcp-status={props.state.status} title={props.endpoint}>
          <span class="mcp-service-label">
            <span class={`dot ${meta.dot}`} />
            {meta.label}
          </span>
          <button class="mcp-copy-button" type="button" onClick={copyEndpoint} aria-label="复制 MCP 地址" title={`复制 ${props.endpoint}`}>
            {copied.value ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
            {copied.value ? '已复制' : '复制地址'}
          </button>
        </span>
      )
    }
  },
})
