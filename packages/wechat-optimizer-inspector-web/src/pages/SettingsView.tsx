import { Settings2 } from '@lucide/vue'
import { defineComponent } from 'vue'
import BuildSettingsPanel from '../components/BuildSettingsPanel'

export default defineComponent({
  name: 'SettingsView',
  setup() {
    return () => (
      <div class="settings-page">
        <header class="settings-page-heading">
          <span class="settings-page-icon"><Settings2 size={22} aria-hidden="true" /></span>
          <div>
            <h1>构建配置</h1>
            <p>集中管理分析命令、产物目录、包体预算与 MCP mutation 权限。</p>
          </div>
        </header>
        <BuildSettingsPanel />
      </div>
    )
  },
})
