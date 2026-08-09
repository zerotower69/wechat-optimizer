import type { PropType } from 'vue'
import type { ExplorerGroup } from '../lib/graph-model'
import { defineComponent } from 'vue'

const DOT_CLASS = { 'main': 'main', 'subpackage': 'subpackage', 'third-party': 'third-party' } as const

export default defineComponent({
  name: 'PackageExplorer',
  props: {
    groups: { type: Array as PropType<ExplorerGroup[]>, required: true },
    selected: { type: String, default: '' },
    query: { type: String, default: '' },
  },
  emits: ['select', 'update:query'],
  setup(props, { emit }) {
    return () => (
      <aside class="explorer-panel">
        <div class="panel-heading">
          <strong>Package Explorer</strong>
          <small>
            {props.groups.reduce((sum, group) => sum + group.items.length, 0)}
            {' '}
            个分组
          </small>
        </div>
        <input
          class="explorer-search"
          aria-label="筛选依赖包"
          placeholder="筛选包或分包…"
          value={props.query}
          onInput={(event: Event) => emit('update:query', (event.target as HTMLInputElement).value)}
        />
        <div class="explorer-tree">
          {props.groups.map(group => (
            <section key={group.kind}>
              <h3>{group.label}</h3>
              {group.items.map(item => (
                <button class={item.key === props.selected ? 'active' : ''} key={item.key} onClick={() => emit('select', item.key)}>
                  <i class={`scope-dot ${DOT_CLASS[group.kind]}`} />
                  <span title={item.label}>{item.label}</span>
                  <small>{item.count}</small>
                </button>
              ))}
            </section>
          ))}
          {props.groups.length === 0 && <div class="explorer-empty">没有匹配项</div>}
        </div>
      </aside>
    )
  },
})
