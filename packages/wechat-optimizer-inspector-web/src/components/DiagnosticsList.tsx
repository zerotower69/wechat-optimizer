import type { PropType } from 'vue'
import { defineComponent } from 'vue'

export interface DiagnosticRow {
  id?: string
  kind?: string
  level?: string
  message?: string
  [key: string]: unknown
}

function levelClass(level?: string): string {
  if (level === 'error')
    return 'error'
  if (level === 'warning')
    return 'warning'
  return 'info'
}

export default defineComponent({
  name: 'DiagnosticsList',
  props: {
    diagnostics: { type: Array as PropType<DiagnosticRow[]>, required: true },
  },
  setup(props) {
    return () => (
      <div class="diag-list">
        {props.diagnostics.length === 0 && <div class="placeholder" style="padding:24px">没有诊断信息 🎉</div>}
        {props.diagnostics.map((item, index) => (
          <div class="diag-item" key={item.id ?? index}>
            <span class={`badge ${levelClass(item.level)}`}>{item.level ?? 'info'}</span>
            <div class="msg">
              <div>{item.message ?? item.id ?? '(无描述)'}</div>
              {item.id && item.id !== item.message && <div class="ctx mono">{item.id}</div>}
            </div>
            {item.kind && <span class="badge">{item.kind}</span>}
          </div>
        ))}
      </div>
    )
  },
})
