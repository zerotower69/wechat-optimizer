import type { SourceModalState } from '@kaitow/wechat-optimizer-inspector/client'
import { openInLocalEditor, openSourceModal } from '@kaitow/wechat-optimizer-inspector/client'
import { reactive } from 'vue'
import { useBridge } from './bridge'

export interface SourceModalStoreState {
  visible: boolean
  busy: boolean
  data?: SourceModalState
  editorMessage?: string
}

const state = reactive<SourceModalStoreState>({ visible: false, busy: false })

export function useSourceModal() {
  async function open(nodeId: string): Promise<void> {
    const bridge = useBridge()
    state.visible = true
    state.busy = true
    state.editorMessage = undefined
    state.data = { status: 'loading', nodeId }
    try {
      state.data = await openSourceModal(bridge.ensureApp().client, nodeId)
    }
    finally {
      state.busy = false
    }
  }

  function close(): void {
    state.visible = false
    state.data = undefined
    state.editorMessage = undefined
  }

  async function openInEditor(mode: 'preferred' | 'vscode' | 'system' = 'preferred'): Promise<void> {
    const bridge = useBridge()
    const current = state.data
    if (!current || current.status !== 'ready')
      return
    state.editorMessage = undefined
    const result = await openInLocalEditor(bridge.ensureApp().client, current, mode)
    state.editorMessage = result.opened
      ? `已通过${result.mode === 'vscode' ? ' VS Code' : '系统默认程序'}打开${result.fallback ? '（回退模式）' : ''}。`
      : `打开失败：${result.message ?? '未知原因'}`
  }

  return { state, open, close, openInEditor }
}
