import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildArtifactDependencyGraphSnapshot, buildNodeModulesArtifactDependencyGraph, resolveArtifactDependencyClosure } from './artifact-dependency-graph'

const temporaryDirectories: string[] = []

function writeFile(rootDir: string, relativePath: string, content: string) {
  const filePath = path.join(rootDir, relativePath)
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, content)
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

describe('artifact dependency graph', () => {
  it('finds package dependencies from relative require and usingComponents paths', () => {
    const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uniapp-artifact-graph-'))
    temporaryDirectories.push(distDir)

    writeFile(distDir, 'node-modules/@scope/a/components/index.js', 'require("../../../b/index.js")')
    writeFile(distDir, 'node-modules/@scope/a/components/index.json', JSON.stringify({
      usingComponents: {
        dependency: '../../../b/component/index',
      },
    }))
    writeFile(distDir, 'node-modules/b/index.js', 'require("../c/index.js")')
    writeFile(distDir, 'node-modules/b/component/index.js', '')
    writeFile(distDir, 'node-modules/c/index.js', '')

    const graph = buildNodeModulesArtifactDependencyGraph(distDir)

    expect([...graph.dependencies.get('@scope/a') ?? []]).toEqual(['b'])
    expect([...graph.dependencies.get('b') ?? []]).toEqual(['c'])
    expect([...resolveArtifactDependencyClosure(graph, ['@scope/a'])]).toEqual(['@scope/a', 'b', 'c'])
  })

  it('captures final artifact edges and cross-subpackage diagnostics', () => {
    const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uniapp-artifact-snapshot-'))
    temporaryDirectories.push(distDir)

    writeFile(distDir, 'app.json', JSON.stringify({
      subPackages: [{ root: 'pages-client', pages: ['index'] }, { root: 'pages-independent', independent: true, pages: ['index'] }],
    }))
    writeFile(distDir, 'common/vendor.js', [
      'require("../pages-client/common/vendor.js")',
      'require("./missing.js")',
    ].join('\n'))
    writeFile(distDir, 'pages-client/common/vendor.js', '')
    writeFile(distDir, 'pages-client/allowed.js', 'require("../common/vendor.js")')
    writeFile(distDir, 'pages-independent/index.js', 'require("../common/vendor.js")')
    writeFile(distDir, 'pages-client/index.json', JSON.stringify({
      usingComponents: { card: './components/card' },
    }))
    writeFile(distDir, 'pages-client/components/card.js', '')
    writeFile(distDir, 'pages-client/index.wxml', '<import src="./section.wxml" />')
    writeFile(distDir, 'pages-client/section.wxml', '')
    writeFile(distDir, 'pages-client/index.wxss', '@import "./theme.wxss";')
    writeFile(distDir, 'pages-client/theme.wxss', '')

    const snapshot = buildArtifactDependencyGraphSnapshot(distDir)

    expect(snapshot).toMatchObject({
      schemaVersion: 1,
      stage: 'final',
    })
    expect(snapshot.nodes).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'common/vendor.js', scope: 'main' }),
      expect.objectContaining({ id: 'pages-client/common/vendor.js', scope: 'subpackage', subpackageRoot: 'pages-client' }),
      expect.objectContaining({ id: 'pages-independent/index.js', independent: true }),
    ]))
    expect(snapshot.links).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'common/vendor.js', target: 'pages-client/common/vendor.js', type: 'static', referenceType: 'require' }),
      expect.objectContaining({ source: 'pages-client/index.json', target: 'pages-client/components/card.js', type: 'static', referenceType: 'using-component' }),
      expect.objectContaining({ source: 'pages-client/index.wxml', target: 'pages-client/section.wxml', type: 'static', referenceType: 'template-import' }),
      expect.objectContaining({ source: 'pages-client/index.wxss', target: 'pages-client/theme.wxss', type: 'static', referenceType: 'style-import' }),
    ]))
    expect(snapshot.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        type: 'cross-subpackage-sync-reference',
        source: 'common/vendor.js',
        target: 'pages-client/common/vendor.js',
        referenceType: 'require',
      }),
      expect.objectContaining({
        type: 'missing-relative-reference',
        source: 'common/vendor.js',
        request: './missing.js',
      }),
      expect.objectContaining({
        type: 'cross-subpackage-sync-reference',
        source: 'pages-independent/index.js',
        target: 'common/vendor.js',
      }),
    ]))
    expect(snapshot.diagnostics).not.toEqual(expect.arrayContaining([
      expect.objectContaining({
        type: 'cross-subpackage-sync-reference',
        source: 'pages-client/allowed.js',
      }),
    ]))
  })

  it('classifies files under a nested subpackage root as subpackage instead of main', () => {
    const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uniapp-artifact-nested-'))
    temporaryDirectories.push(distDir)

    writeFile(distDir, 'app.json', JSON.stringify({
      subPackages: [{ root: 'xiaoe-decoration/packages/basic', pages: ['pages/index'] }],
    }))
    writeFile(distDir, 'common/vendor.js', '')
    writeFile(distDir, 'xiaoe-decoration/packages/basic/components/richtext.js', 'require("../../../common/vendor.js")')

    const snapshot = buildArtifactDependencyGraphSnapshot(distDir)
    const nestedNode = snapshot.nodes.find(node => node.id === 'xiaoe-decoration/packages/basic/components/richtext.js')

    expect(nestedNode).toMatchObject({
      scope: 'subpackage',
      subpackageRoot: 'xiaoe-decoration/packages/basic',
    })
    // 只取路径第一段会得到 xiaoe-decoration，匹配不到完整 root，从而误判为主包。
    expect(nestedNode).not.toMatchObject({ scope: 'main' })
  })

  it('prefers the longest matching root when subpackage roots overlap', () => {
    const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uniapp-artifact-overlap-'))
    temporaryDirectories.push(distDir)

    writeFile(distDir, 'app.json', JSON.stringify({
      subPackages: [
        { root: 'xiaoe-decoration', pages: ['index'] },
        { root: 'xiaoe-decoration/packages/basic', pages: ['index'] },
      ],
    }))
    writeFile(distDir, 'xiaoe-decoration/packages/basic/components/richtext.js', '')

    const snapshot = buildArtifactDependencyGraphSnapshot(distDir)

    expect(snapshot.nodes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: 'xiaoe-decoration/packages/basic/components/richtext.js',
        scope: 'subpackage',
        subpackageRoot: 'xiaoe-decoration/packages/basic',
      }),
    ]))
  })

  it('scans WXS files and resolves their relative modules', () => {
    const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uniapp-artifact-wxs-'))
    temporaryDirectories.push(distDir)
    writeFile(distDir, 'static/wxs/format.wxs', 'module.exports = require("./shared.wxs")')
    writeFile(distDir, 'static/wxs/shared.wxs', 'module.exports = {}')

    const snapshot = buildArtifactDependencyGraphSnapshot(distDir)
    expect(snapshot.nodes).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'static/wxs/format.wxs', extension: '.wxs' }),
    ]))
    expect(snapshot.links).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'static/wxs/format.wxs', target: 'static/wxs/shared.wxs', referenceType: 'wxs-import' }),
    ]))
  })

  it('keeps plugin and ext references as external nodes', () => {
    const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uniapp-artifact-external-'))
    temporaryDirectories.push(distDir)
    writeFile(distDir, 'pages/index.js', 'require("plugin://analytics"); require("ext://shared")')

    const snapshot = buildArtifactDependencyGraphSnapshot(distDir)
    expect(snapshot.nodes).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'external:plugin://analytics', scope: 'external' }),
      expect.objectContaining({ id: 'external:ext://shared', scope: 'external' }),
    ]))
    expect(snapshot.diagnostics).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'missing-relative-reference' }),
    ]))
  })
})
