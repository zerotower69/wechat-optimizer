import { defineComponent, onMounted, onUnmounted, ref } from 'vue'
import { shortPath } from '../lib/format'
import { useSourceModal } from '../state/source-modal'
import AuthGate from './AuthGate'

const UNRESOLVED_REASONS: Record<string, string> = {
  'virtual-module-unresolved': '该模块是虚拟模块，无法映射到磁盘文件。',
  'outside-project-root': '该模块位于项目根目录之外，Bridge 不允许读取。',
  'not-found': '未找到对应的源文件。',
  'unsupported-path': '不支持的路径类型。',
}

export default defineComponent({
  name: 'SourceModalHost',
  setup() {
    const modal = useSourceModal()
    const copied = ref(false)

    const onKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && modal.state.visible)
        modal.close()
    }
    onMounted(() => window.addEventListener('keydown', onKeydown))
    onUnmounted(() => window.removeEventListener('keydown', onKeydown))

    return () => {
      const { visible, data, busy } = modal.state
      if (!visible || !data)
        return null

      let body
      if (data.status === 'loading' || busy) {
        body = <div class="empty">正在加载源码…</div>
      }
      else if (data.status === 'authorization-required') {
        body = (
          <AuthGate onAuthorized={() => {
            if (data.nodeId)
              void modal.open(data.nodeId)
          }}
          />
        )
      }
      else if (data.status === 'unresolved') {
        body = <div class="empty">{UNRESOLVED_REASONS[data.reason ?? ''] ?? '无法解析该模块。'}</div>
      }
      else if (data.status === 'error') {
        body = (
          <div class="empty">
            加载失败：
            {data.message ?? '未知错误'}
          </div>
        )
      }
      else if (data.content) {
        const selected = data.content.selectedRange
        const lines = data.content.content.split('\n')
        body = (
          <pre>
            {lines.map((line, index) => {
              const lineNumber = index + 1
              const isSelected = selected && lineNumber >= selected.startLine && lineNumber <= selected.endLine
              return <span class={`line${isSelected ? ' selected' : ''}`}>{line || ' '}</span>
            })}
          </pre>
        )
      }

      const ready = data.status === 'ready'
      return (
        <div class="modal-backdrop" onClick={() => modal.close()}>
          <div class={['modal-panel', !ready && 'compact']} onClick={(event: MouseEvent) => event.stopPropagation()}>
            <div class="modal-head">
              <span class="path">{data.location ? shortPath(data.location.path, 120) : data.nodeId ?? ''}</span>
              {data.package?.name && (
                <span class="badge">
                  {data.package.name}
                  {data.package.version ? `@${data.package.version}` : ''}
                </span>
              )}
              <button class="close" title="关闭 (Esc)" onClick={() => modal.close()}>✕</button>
            </div>
            <div class="modal-toolbar">
              {ready && data.content && (
                <span>
                  {data.content.lineCount}
                  {' '}
                  行 ·
                  {' '}
                  {data.content.language}
                </span>
              )}
              <span style="flex:1" />
              {ready && (
                <>
                  <button
                    class="btn secondary"
                    onClick={() => {
                      if (!data.content)
                        return
                      void navigator.clipboard.writeText(data.content.content).then(() => {
                        copied.value = true
                        setTimeout(() => {
                          copied.value = false
                        }, 1_500)
                      })
                    }}
                  >
                    {copied.value ? '已复制' : '复制源码'}
                  </button>
                  <button class="btn secondary" onClick={() => void modal.openInEditor('vscode')}>在 VS Code 打开</button>
                  <button class="btn secondary" onClick={() => void modal.openInEditor('system')}>系统默认打开</button>
                </>
              )}
            </div>
            {modal.state.editorMessage && <div class="alert error" style="margin:8px 16px 0">{modal.state.editorMessage}</div>}
            <div class="modal-body">{body}</div>
          </div>
        </div>
      )
    }
  },
})
