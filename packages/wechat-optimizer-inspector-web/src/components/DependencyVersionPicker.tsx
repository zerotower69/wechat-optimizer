import type { DependencyCompatibilityResponse, PackageVersionsResponse, ProjectDependency } from '@kaitow/wechat-optimizer-inspector/client'
import type { PropType } from 'vue'
import { Check, ChevronDown, CircleAlert, Download, LoaderCircle, RefreshCw, ShieldCheck, ShieldX, Tag, TriangleAlert } from '@lucide/vue'
import { defineComponent } from 'vue'
import { registryDisplayName } from '../pages/dependency-view-model'

export default defineComponent({
  name: 'DependencyVersionPicker',
  props: {
    dependency: { type: Object as PropType<ProjectDependency>, required: true },
    versions: { type: Object as PropType<PackageVersionsResponse | undefined>, default: undefined },
    open: { type: Boolean, default: false },
    loading: { type: Boolean, default: false },
    error: { type: String, default: '' },
    selectedVersion: { type: String, default: '' },
    compatibility: { type: Object as PropType<DependencyCompatibilityResponse | undefined>, default: undefined },
    compatibilityLoading: { type: Boolean, default: false },
    compatibilityError: { type: String, default: '' },
    installEnabled: { type: Boolean, default: false },
    installing: { type: Boolean, default: false },
  },
  emits: {
    toggle: () => true,
    load: () => true,
    select: (version: string) => typeof version === 'string',
    install: () => true,
  },
  setup(props, { emit }) {
    const toggle = () => {
      emit('toggle')
      if (!props.versions && !props.loading && !props.error)
        emit('load')
    }
    return () => (
      <div class="dependency-version-picker">
        <button class={['dependency-version-trigger', props.open && 'active']} type="button" aria-expanded={props.open} title="查看可安装版本" onClick={toggle}>
          <span>V</span>
          <ChevronDown size={12} aria-hidden="true" />
        </button>
        {props.open && (
          <aside class="dependency-version-popover" role="dialog" aria-label={`${props.dependency.name} 可安装版本`}>
            <header class="dependency-version-head">
              <div>
                <strong>{props.dependency.name}</strong>
                <span>
                  当前
                  {' '}
                  {props.dependency.current}
                </span>
              </div>
              {props.versions?.latest && (
                <code>
                  latest
                  {' '}
                  {props.versions.latest}
                </code>
              )}
            </header>
            <div class="dependency-version-registry">
              <span title={(props.versions?.registry ?? props.dependency.registry).url}>
                Registry ·
                {' '}
                <code>{registryDisplayName((props.versions?.registry ?? props.dependency.registry).url)}</code>
              </span>
              <button type="button" disabled={props.loading} onClick={() => emit('load')}>
                <RefreshCw class={props.loading ? 'spin' : ''} size={12} aria-hidden="true" />
                刷新
              </button>
            </div>
            {props.loading && (
              <div class="dependency-version-state">
                <LoaderCircle class="spin" size={15} aria-hidden="true" />
                正在查询 npm Registry…
              </div>
            )}
            {props.error && (
              <div class="dependency-version-state error">
                <TriangleAlert size={15} aria-hidden="true" />
                {props.error}
              </div>
            )}
            {props.versions && (
              <div class="dependency-version-list">
                {props.versions.versions.map(version => (
                  <button class={['dependency-version-option', props.selectedVersion === version && 'selected']} type="button" key={version} onClick={() => emit('select', version)}>
                    <span>
                      {props.selectedVersion === version ? <Check size={13} aria-hidden="true" /> : <Tag size={13} aria-hidden="true" />}
                      <code>{version}</code>
                    </span>
                    <span class="dependency-version-tags">
                      {props.versions?.latest === version && <small>latest</small>}
                      {version.includes('-') && <small>prerelease</small>}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {props.selectedVersion && (
              <section class="dependency-peer-check">
                <header>
                  <span>Peer 兼容检查</span>
                  {props.compatibilityLoading
                    ? (
                        <small>
                          <LoaderCircle class="spin" size={12} aria-hidden="true" />
                          检查中
                        </small>
                      )
                    : props.compatibility?.blocking
                      ? (
                          <small class="blocked">
                            <ShieldX size={12} aria-hidden="true" />
                            禁止安装
                          </small>
                        )
                      : props.compatibility
                        ? (
                            <small class="compatible">
                              <ShieldCheck size={12} aria-hidden="true" />
                              兼容
                            </small>
                          )
                        : null}
                </header>
                {props.compatibilityError && (
                  <div class="dependency-peer-message error">
                    <CircleAlert size={13} aria-hidden="true" />
                    {props.compatibilityError}
                  </div>
                )}
                {props.compatibility && props.compatibility.peers.length === 0 && (
                  <div class="dependency-peer-message">
                    <ShieldCheck size={13} aria-hidden="true" />
                    该版本未声明 Peer 依赖。
                  </div>
                )}
                {props.compatibility && props.compatibility.peers.length > 0 && (
                  <div class="dependency-peer-list">
                    {props.compatibility.peers.map(peer => (
                      <div class={['dependency-peer-item', peer.status]} key={peer.name} title={peer.reason}>
                        {peer.status === 'compatible' ? <ShieldCheck size={13} aria-hidden="true" /> : <CircleAlert size={13} aria-hidden="true" />}
                        <div>
                          <strong>{peer.name}</strong>
                          <span>
                            {peer.required}
                            {peer.optional ? ' · optional' : ''}
                          </span>
                        </div>
                        <code>{peer.installedVersion ?? peer.declaredRange ?? '缺失'}</code>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
            <footer class="dependency-version-footer">
              {props.installEnabled
                ? (
                    <button class="dependency-install-button" type="button" disabled={!props.selectedVersion || props.installing || props.compatibilityLoading || props.compatibility?.blocking || Boolean(props.compatibilityError)} onClick={() => emit('install')}>
                      {props.installing ? <LoaderCircle class="spin" size={13} aria-hidden="true" /> : <Download size={13} aria-hidden="true" />}
                      {props.installing ? '安装中…' : props.selectedVersion ? `安装 ${props.selectedVersion}` : '选择版本后安装'}
                    </button>
                  )
                : <span>Bridge 未开启依赖安装，仅支持版本查询。</span>}
              {props.installEnabled && props.compatibility?.blocking && <span class="dependency-install-blocked">存在核心依赖不兼容，禁止安装。</span>}
            </footer>
          </aside>
        )}
      </div>
    )
  },
})
