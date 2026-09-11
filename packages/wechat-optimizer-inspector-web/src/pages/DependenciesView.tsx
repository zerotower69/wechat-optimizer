import type { DependencyCompatibilityResponse, DependencySection, PackageVersionsResponse, ProjectDependenciesResponse, ProjectDependency } from '@kaitow/wechat-optimizer-inspector/client'
import { Boxes, FileJson, Globe2, PackageCheck, RadioTower, RefreshCw, Search, ShieldAlert, SquareTerminal } from '@lucide/vue'
import { computed, defineComponent, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import DependencyVersionPicker from '../components/DependencyVersionPicker'
import { useBridge } from '../state/bridge'
import { DEPENDENCY_SECTION_LABELS, filterProjectDependencies, isExactCurrentVersion, registryDisplayName } from './dependency-view-model'

interface VersionState {
  versions?: PackageVersionsResponse
  loading?: boolean
  error?: string
  selectedVersion?: string
  compatibility?: DependencyCompatibilityResponse
  compatibilityLoading?: boolean
  compatibilityError?: string
  installing?: boolean
}

export default defineComponent({
  name: 'DependenciesView',
  setup() {
    const bridge = useBridge()
    const manifest = ref<ProjectDependenciesResponse>()
    const loading = ref(false)
    const error = ref('')
    const notice = ref('')
    const query = ref('')
    const section = ref<DependencySection | 'all'>('all')
    const openedKey = ref('')
    const states = reactive<Record<string, VersionState>>({})

    const visibleDependencies = computed(() => filterProjectDependencies(manifest.value?.dependencies ?? [], query.value, section.value))
    const dependencyKey = (dependency: ProjectDependency) => `${dependency.section}:${dependency.name}`
    const stateFor = (dependency: ProjectDependency) => states[dependencyKey(dependency)] ?? (states[dependencyKey(dependency)] = {})

    const loadCompatibility = async (dependency: ProjectDependency, version: string) => {
      const state = stateFor(dependency)
      state.compatibilityLoading = true
      state.compatibilityError = ''
      state.compatibility = undefined
      try {
        const compatibility = await bridge.ensureApp().client.dependencyCompatibility(dependency.name, version)
        if (state.selectedVersion === version)
          state.compatibility = compatibility
      }
      catch (compatibilityError) {
        if (state.selectedVersion === version)
          state.compatibilityError = compatibilityError instanceof Error ? compatibilityError.message : 'Peer 兼容性检查失败。'
      }
      finally {
        if (state.selectedVersion === version)
          state.compatibilityLoading = false
      }
    }

    const refresh = async () => {
      loading.value = true
      error.value = ''
      try {
        manifest.value = await bridge.ensureApp().client.dependencies()
      }
      catch (refreshError) {
        error.value = refreshError instanceof Error ? refreshError.message : '读取 package.json 失败。'
      }
      finally {
        loading.value = false
      }
    }
    const loadVersions = async (dependency: ProjectDependency) => {
      const state = stateFor(dependency)
      state.loading = true
      state.error = ''
      try {
        state.versions = await bridge.ensureApp().client.dependencyVersions(dependency.name)
        state.selectedVersion = state.versions.latest ?? state.versions.versions[0]
        if (state.selectedVersion)
          await loadCompatibility(dependency, state.selectedVersion)
      }
      catch (versionError) {
        state.error = versionError instanceof Error ? versionError.message : 'npm Registry 查询失败。'
      }
      finally {
        state.loading = false
      }
    }
    const install = async (dependency: ProjectDependency) => {
      const state = stateFor(dependency)
      if (!state.selectedVersion || state.installing || state.compatibilityLoading || state.compatibility?.blocking || state.compatibilityError)
        return
      state.installing = true
      notice.value = ''
      try {
        await bridge.ensureApp().client.installDependency({
          name: dependency.name,
          version: state.selectedVersion,
          section: dependency.section,
          confirmation: `${dependency.name}@${state.selectedVersion}`,
        })
        notice.value = `${dependency.name}@${state.selectedVersion} 安装完成。`
        openedKey.value = ''
        await refresh()
      }
      catch (installError) {
        state.error = installError instanceof Error ? installError.message : '依赖安装失败。'
      }
      finally {
        state.installing = false
      }
    }
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape')
        openedKey.value = ''
    }

    onMounted(() => {
      window.addEventListener('keydown', onKeydown)
      void refresh()
    })
    onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

    return () => (
      <div class="dependencies-page">
        <header class="dependencies-hero">
          <div class="dependencies-title">
            <span class="dependencies-title-icon"><Boxes size={20} aria-hidden="true" /></span>
            <div>
              <span class="eyebrow">PACKAGE.JSON</span>
              <h1>依赖版本管理</h1>
              <p>读取当前项目依赖，并从 npm Registry 按需查询和安装指定版本。</p>
            </div>
          </div>
          <button class="dependencies-refresh" type="button" disabled={loading.value} onClick={() => void refresh()}>
            <RefreshCw class={loading.value ? 'spin' : ''} size={14} aria-hidden="true" />
            刷新
          </button>
        </header>

        {manifest.value && (
          <section class="dependencies-summary">
            <div>
              <FileJson size={15} aria-hidden="true" />
              <span>配置文件</span>
              <code>{manifest.value.packageJson}</code>
            </div>
            <div>
              <PackageCheck size={15} aria-hidden="true" />
              <span>包管理器</span>
              <code>{manifest.value.packageManager}</code>
            </div>
            <div>
              <Boxes size={15} aria-hidden="true" />
              <span>依赖数量</span>
              <code>{manifest.value.dependencies.length}</code>
            </div>
            <div>
              <RadioTower size={15} aria-hidden="true" />
              <span>Registry 配置</span>
              <code>{manifest.value.npmrc ?? 'npm 默认源'}</code>
            </div>
            <div>
              <SquareTerminal size={15} aria-hidden="true" />
              <span>Node 版本</span>
              <code>{manifest.value.environment.nodeVersion}</code>
            </div>
            <div title={`${manifest.value.environment.registry.url} · ${manifest.value.environment.registry.source}`}>
              <Globe2 size={15} aria-hidden="true" />
              <span>终端默认镜像</span>
              <code>{registryDisplayName(manifest.value.environment.registry.url)}</code>
            </div>
          </section>
        )}

        {manifest.value && !manifest.value.installEnabled && (
          <div class="dependencies-warning">
            <ShieldAlert size={16} aria-hidden="true" />
            <span>
              当前为只读模式。需要安装依赖时，请使用
              {' '}
              <code>wechat-inspector run --allow-package-install</code>
              {' '}
              重启 Bridge。
            </span>
          </div>
        )}
        {notice.value && <div class="dependencies-notice">{notice.value}</div>}
        {error.value && <div class="alert error">{error.value}</div>}

        <section class="dependencies-panel">
          <div class="dependencies-toolbar">
            <label class="dependencies-search">
              <Search size={14} aria-hidden="true" />
              <input value={query.value} placeholder="搜索依赖或版本" onInput={(event: Event) => { query.value = (event.target as HTMLInputElement).value }} />
            </label>
            <div class="dependencies-filters">
              {(['all', ...Object.keys(DEPENDENCY_SECTION_LABELS)] as Array<DependencySection | 'all'>).map(value => (
                <button class={section.value === value ? 'active' : ''} type="button" onClick={() => { section.value = value }}>
                  {value === 'all' ? '全部' : DEPENDENCY_SECTION_LABELS[value]}
                </button>
              ))}
            </div>
          </div>

          {loading.value && !manifest.value && <div class="dependencies-empty">正在读取 package.json…</div>}
          {!loading.value && manifest.value && visibleDependencies.value.length === 0 && <div class="dependencies-empty">没有匹配的依赖。</div>}
          <div class="dependencies-list">
            {visibleDependencies.value.map((dependency) => {
              const key = dependencyKey(dependency)
              const state = stateFor(dependency)
              const latest = state.versions?.latest
              return (
                <article class="dependency-row" key={key}>
                  <div class="dependency-name">
                    <strong>{dependency.name}</strong>
                    <span>{DEPENDENCY_SECTION_LABELS[dependency.section]}</span>
                  </div>
                  <div class="dependency-version-cell">
                    <span>当前版本</span>
                    <code>{dependency.current}</code>
                  </div>
                  <div class="dependency-version-cell">
                    <span>npm latest</span>
                    <code class={latest && isExactCurrentVersion(dependency.current, latest) ? 'current' : latest ? 'outdated' : ''}>{latest ?? '点击 V 查询'}</code>
                  </div>
                  <div class="dependency-registry-cell" title={dependency.registry.url}>
                    <span>{dependency.registry.scope ? `${dependency.registry.scope} 镜像` : '镜像源'}</span>
                    <code>{registryDisplayName(dependency.registry.url)}</code>
                  </div>
                  <DependencyVersionPicker
                    dependency={dependency}
                    versions={state.versions}
                    open={openedKey.value === key}
                    loading={state.loading}
                    error={state.error}
                    selectedVersion={state.selectedVersion}
                    compatibility={state.compatibility}
                    compatibilityLoading={state.compatibilityLoading}
                    compatibilityError={state.compatibilityError}
                    installEnabled={manifest.value?.installEnabled}
                    installing={state.installing}
                    onToggle={() => { openedKey.value = openedKey.value === key ? '' : key }}
                    onLoad={() => void loadVersions(dependency)}
                    onSelect={(version: string) => {
                      state.selectedVersion = version
                      void loadCompatibility(dependency, version)
                    }}
                    onInstall={() => void install(dependency)}
                  />
                </article>
              )
            })}
          </div>
        </section>
      </div>
    )
  },
})
