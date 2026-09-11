import type { PropType } from 'vue'
import type { GraphPreferences } from '../lib/graph-preferences'
import type { SettingsDraft, SettingsTab } from '../lib/graph-settings-draft'
import { computed, createCommentVNode, defineComponent, nextTick, ref, toRaw, watch } from 'vue'
import { MAX_VISIBLE_NODES_MAX, MAX_VISIBLE_NODES_MIN } from '../lib/graph-preferences'
import {
  cloneGraphPreferences,
  commitDraft,
  createSettingsDraft,
  isDraftDirty,
  maxNodesWarning,
  restoreAllDefaults,
  restoreTabDefaults,
} from '../lib/graph-settings-draft'

const TABS: Array<{ key: SettingsTab, label: string }> = [
  { key: 'graph', label: '图谱' },
  { key: 'animation', label: '动画' },
  { key: 'appearance', label: '外观' },
]

const PALETTE_FIELDS: Array<{ key: keyof GraphPreferences['palette'], label: string }> = [
  { key: 'source', label: 'Source 来源' },
  { key: 'npm', label: 'NPM 依赖' },
  { key: 'chunk', label: 'Chunk 分片' },
  { key: 'virtual', label: 'Virtual 虚拟' },
  { key: 'asset', label: 'Asset 资源' },
  { key: 'unresolved', label: 'Unresolved 未解析' },
  { key: 'pinned', label: '固定节点' },
  { key: 'locatedCore', label: '定位核心' },
  { key: 'locatedGlow', label: '定位辉光' },
]

export default defineComponent({
  name: 'GraphSettingsModal',
  props: {
    open: { type: Boolean, default: false },
    prefs: { type: Object as PropType<GraphPreferences>, required: true },
  },
  emits: {
    save: (prefs: GraphPreferences) => Boolean(prefs),
    close: () => true,
  },
  setup(props, { emit }) {
    const activeTab = ref<SettingsTab>('graph')
    const settings = ref<SettingsDraft>(createSettingsDraft(toRaw(props.prefs)))
    const restoreMenuOpen = ref(false)
    const confirmRestoreAll = ref(false)
    let restoreFocusTarget: HTMLElement | undefined

    watch(() => props.open, (open) => {
      if (open) {
        settings.value = createSettingsDraft(toRaw(props.prefs))
        activeTab.value = 'graph'
        restoreMenuOpen.value = false
        confirmRestoreAll.value = false
        restoreFocusTarget = (document.activeElement as HTMLElement | undefined) ?? undefined
        void nextTick(() => {
          (document.querySelector('.settings-modal [data-autofocus]') as HTMLElement | null)?.focus()
        })
      }
      else if (restoreFocusTarget) {
        restoreFocusTarget.focus?.()
        restoreFocusTarget = undefined
      }
    })

    const dirty = computed(() => isDraftDirty(settings.value))
    const warning = computed(() => maxNodesWarning(settings.value.draft))

    const updateDraft = (mutate: (draft: GraphPreferences) => void) => {
      const next: SettingsDraft = {
        base: cloneGraphPreferences(toRaw(settings.value.base)),
        draft: cloneGraphPreferences(toRaw(settings.value.draft)),
      }
      mutate(next.draft)
      settings.value = next
      restoreMenuOpen.value = false
    }
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        emit('close')
      }
    }
    const restoreCurrentTab = () => {
      settings.value = restoreTabDefaults(toRaw(settings.value), activeTab.value)
      restoreMenuOpen.value = false
      confirmRestoreAll.value = false
    }
    const requestRestoreAll = () => {
      restoreMenuOpen.value = false
      confirmRestoreAll.value = true
    }
    const applyRestoreAll = () => {
      settings.value = restoreAllDefaults(toRaw(settings.value))
      confirmRestoreAll.value = false
    }

    return () => {
      if (!props.open)
        return createCommentVNode('v-if', true)
      const draft = settings.value.draft
      return (
        <div class="settings-modal-backdrop" onClick={() => emit('close')}>
          <div
            class="settings-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Graph 页面配置"
            onClick={(event: MouseEvent) => event.stopPropagation()}
            onKeydown={onKeydown}
          >
            <header>
              <h2>Graph 页面配置</h2>
              <button class="btn secondary" data-autofocus aria-label="关闭配置弹窗" onClick={() => emit('close')}>×</button>
            </header>
            <nav class="settings-tabs" role="tablist">
              {TABS.map(tab => (
                <button
                  key={tab.key}
                  role="tab"
                  aria-selected={activeTab.value === tab.key}
                  class={activeTab.value === tab.key ? 'active' : ''}
                  onClick={() => { activeTab.value = tab.key }}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
            {activeTab.value === 'graph' && (
              <section class="settings-pane">
                <label>
                  <span>
                    最大可见节点（
                    {MAX_VISIBLE_NODES_MIN}
                    –
                    {MAX_VISIBLE_NODES_MAX}
                    ）
                  </span>
                  <input
                    type="number"
                    min={MAX_VISIBLE_NODES_MIN}
                    max={MAX_VISIBLE_NODES_MAX}
                    value={draft.maxVisibleNodes}
                    onInput={(event: Event) => {
                      const value = Number((event.target as HTMLInputElement).value)
                      updateDraft((next) => {
                        next.maxVisibleNodes = Number.isFinite(value) ? Math.floor(value) : 0
                      })
                    }}
                  />
                </label>
                {warning.value && <p class="settings-warning">超过 200 个节点属于高负载模式，物理计算与动画帧率可能下降。</p>}
                <label>
                  <span>节点文字标签</span>
                  <select
                    value={draft.labelVisibility}
                    onChange={(event: Event) => {
                      const value = (event.target as HTMLSelectElement).value as GraphPreferences['labelVisibility']
                      updateDraft((next) => {
                        next.labelVisibility = value
                      })
                    }}
                  >
                    <option value="selected-hover">选中或悬停时显示</option>
                    <option value="always">始终显示</option>
                    <option value="never">从不显示</option>
                  </select>
                </label>
                <label>
                  <span>物理强度</span>
                  <select
                    value={draft.physicsPreset}
                    onChange={(event: Event) => {
                      const value = (event.target as HTMLSelectElement).value as GraphPreferences['physicsPreset']
                      updateDraft((next) => {
                        next.physicsPreset = value
                      })
                    }}
                  >
                    <option value="vue-devtools">vue-devtools 基线</option>
                    <option value="soft">柔和</option>
                    <option value="compact">紧凑</option>
                  </select>
                </label>
              </section>
            )}
            {activeTab.value === 'animation' && (
              <section class="settings-pane">
                <label class="check-row">
                  <input
                    type="checkbox"
                    checked={draft.animation.edgeFlowEnabled}
                    onChange={(event: Event) => {
                      const checked = (event.target as HTMLInputElement).checked
                      updateDraft((next) => {
                        next.animation.edgeFlowEnabled = checked
                      })
                    }}
                  />
                  <span>依赖连线流光</span>
                </label>
                <label>
                  <span>流光范围</span>
                  <select
                    value={draft.animation.edgeFlowMode}
                    onChange={(event: Event) => {
                      const value = (event.target as HTMLSelectElement).value as GraphPreferences['animation']['edgeFlowMode']
                      updateDraft((next) => {
                        next.animation.edgeFlowMode = value
                      })
                    }}
                  >
                    <option value="focus">仅固定节点一跳关系</option>
                    <option value="all">全部可见连线</option>
                  </select>
                </label>
                <label>
                  <span>流光速度</span>
                  <select
                    value={draft.animation.edgeFlowSpeed}
                    onChange={(event: Event) => {
                      const value = Number((event.target as HTMLSelectElement).value) as GraphPreferences['animation']['edgeFlowSpeed']
                      updateDraft((next) => {
                        next.animation.edgeFlowSpeed = value
                      })
                    }}
                  >
                    <option value={1}>慢</option>
                    <option value={2}>较慢</option>
                    <option value={3}>中</option>
                    <option value={4}>较快</option>
                    <option value={5}>快</option>
                  </select>
                </label>
                <label>
                  <span>同时流光数量</span>
                  <select
                    value={draft.animation.edgeFlowCount}
                    onChange={(event: Event) => {
                      const value = Number((event.target as HTMLSelectElement).value) as GraphPreferences['animation']['edgeFlowCount']
                      updateDraft((next) => {
                        next.animation.edgeFlowCount = value
                      })
                    }}
                  >
                    <option value={1}>少</option>
                    <option value={2}>较少</option>
                    <option value={3}>中</option>
                    <option value={4}>较多</option>
                    <option value={5}>多</option>
                  </select>
                </label>
                <label class="check-row">
                  <input
                    type="checkbox"
                    checked={draft.animation.reduceMotion}
                    onChange={(event: Event) => {
                      const checked = (event.target as HTMLInputElement).checked
                      updateDraft((next) => {
                        next.animation.reduceMotion = checked
                      })
                    }}
                  />
                  <span>减少动画（停止物理过渡与流光）</span>
                </label>
              </section>
            )}
            {activeTab.value === 'appearance' && (
              <section class="settings-pane palette-grid">
                {PALETTE_FIELDS.map(field => (
                  <label key={field.key}>
                    <span>{field.label}</span>
                    <input
                      type="color"
                      value={draft.palette[field.key]}
                      onInput={(event: Event) => {
                        const value = (event.target as HTMLInputElement).value
                        updateDraft((next) => {
                          next.palette[field.key] = value.toUpperCase()
                        })
                      }}
                    />
                  </label>
                ))}
              </section>
            )}
            <footer>
              <div class="split-button">
                <button onClick={restoreCurrentTab}>恢复默认</button>
                <button
                  aria-label="恢复默认选项菜单"
                  aria-expanded={restoreMenuOpen.value}
                  onClick={() => { restoreMenuOpen.value = !restoreMenuOpen.value }}
                >
                  ▾
                </button>
                {restoreMenuOpen.value && (
                  <menu class="split-menu">
                    <li><button onClick={restoreCurrentTab}>恢复当前 Tab</button></li>
                    <li><button onClick={requestRestoreAll}>恢复全部配置</button></li>
                  </menu>
                )}
              </div>
              {confirmRestoreAll.value && (
                <div class="confirm-strip" role="alertdialog" aria-label="确认恢复全部配置">
                  <span>确认恢复全部页面配置？草稿将整体替换为默认值。</span>
                  <button onClick={applyRestoreAll}>确认恢复</button>
                  <button class="secondary" onClick={() => { confirmRestoreAll.value = false }}>取消</button>
                </div>
              )}
              <span class="flex-gap" />
              <button class="btn secondary" onClick={() => emit('close')}>取消</button>
              <button class="btn" disabled={!dirty.value} onClick={() => emit('save', commitDraft(toRaw(settings.value)))}>保存配置</button>
            </footer>
          </div>
        </div>
      )
    }
  },
})
