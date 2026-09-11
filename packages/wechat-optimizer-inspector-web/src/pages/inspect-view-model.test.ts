import { describe, expect, it } from 'vitest'
import { createArtifactPreviewView, createInspectionViewModel, createNodeRuntimeView } from './inspect-view-model'

describe('inspection view model', () => {
  it('maps the Bridge inspection response to display fields', () => {
    const view = createInspectionViewModel({
      project: {
        root: '/workspace/demo',
        manifest: { project: { name: 'demo-project', version: '1.2.3' } },
      },
      adapter: 'uniapp-vite',
      adapterSource: 'builtin',
      config: 'inspector.config.ts',
      configPath: '/workspace/demo/inspector.config.ts',
      plan: {
        stages: [
          { outputDirectory: 'dist/build/mp-weixin' },
          { outputDirectory: 'dist/build/mp-weixin' },
        ],
      },
    })

    expect(view).toMatchObject({
      projectName: 'demo-project',
      projectVersion: '1.2.3',
      adapterId: 'uniapp-vite',
      adapterSource: 'builtin',
      configSource: 'inspector.config.ts',
      configPath: '/workspace/demo/inspector.config.ts',
      outputDirectory: 'dist/build/mp-weixin',
    })
  })

  it('formats an initialized artifact preview for display', () => {
    expect(createArtifactPreviewView({
      size: 6 * 1024 * 1024,
      mainPackageSize: 1024 * 1024,
      fileCount: 1014,
      packages: 2,
      subpackages: [
        { root: 'pages-client', size: 2 * 1024 * 1024 },
        { root: 'pages-common', size: 3 * 1024 * 1024 },
      ],
    })).toEqual({
      size: '6.0 MB',
      mainPackageSize: '1.0 MB',
      fileCount: '1014',
      packages: '2',
      subpackages: [
        { root: 'pages-client', size: '2.0 MB' },
        { root: 'pages-common', size: '3.0 MB' },
      ],
    })
  })

  it('blocks analysis when NVM or the selected Node version is unavailable', () => {
    expect(createNodeRuntimeView({ status: 'missing-nvm', requestedVersion: '14' })).toMatchObject({ blocked: true, version: '14', message: expect.stringContaining('未检测到 NVM') })
    expect(createNodeRuntimeView({ status: 'missing-version', requestedVersion: '16' })).toMatchObject({ blocked: true, version: '16', message: expect.stringContaining('尚未安装') })
    expect(createNodeRuntimeView({ status: 'ready', resolvedVersion: '14.21.3' })).toEqual({ blocked: false, status: 'ready', version: '14.21.3' })
  })
})
