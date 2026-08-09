import { defineComponent, onMounted, onUnmounted, watch } from 'vue'
import { RouterView, useRouter } from 'vue-router'
import SourceModalHost from './components/SourceModalHost'
import StatusBar from './components/StatusBar'
import { useBridge } from './state/bridge'

export default defineComponent({
  name: 'InspectorApp',
  setup() {
    const bridge = useBridge()
    const router = useRouter()

    onMounted(() => {
      void bridge.init()
    })

    watch(() => bridge.state.phase, (phase) => {
      const current = router.currentRoute.value.path
      if (phase === 'failed' && current !== '/error') {
        void router.push('/error')
      }
      if (phase === 'ready' && current === '/error') {
        void router.push('/')
      }
    })

    const onKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        /* SourceModalHost handles its own Escape; kept for future global shortcuts */
      }
    }
    window.addEventListener('keydown', onKeydown)
    onUnmounted(() => window.removeEventListener('keydown', onKeydown))

    return () => {
      const phase = bridge.state.phase
      const content = phase === 'booting' || phase === 'connecting' || phase === 'gate'
        ? <div class="placeholder">正在连接 Bridge…</div>
        : <RouterView />
      return (
        <div class="app-shell">
          <StatusBar />
          <main class="app-main">{content}</main>
          <SourceModalHost />
        </div>
      )
    }
  },
})
