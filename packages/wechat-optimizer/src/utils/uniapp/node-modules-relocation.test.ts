import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { relocateNodeModulesPackages } from './node-modules-relocation'

const temporaryDirectories: string[] = []

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

describe('relocateNodeModulesPackages', () => {
  it('copies packages, rewrites subpackage references, and removes unused main copies', () => {
    const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uniapp-relocation-'))
    temporaryDirectories.push(distDir)

    const sourceDir = path.join(distDir, 'node-modules/@scope/pkg/component')
    const targetDir = path.join(distDir, 'pages-demo/components')
    fs.mkdirSync(sourceDir, { recursive: true })
    fs.mkdirSync(targetDir, { recursive: true })
    fs.mkdirSync(path.join(distDir, 'common'), { recursive: true })
    fs.writeFileSync(path.join(distDir, 'common/vendor.js'), '')
    fs.writeFileSync(path.join(sourceDir, 'index.js'), 'require("../../../../common/vendor.js")')
    fs.writeFileSync(path.join(targetDir, 'index.json'), JSON.stringify({
      usingComponents: {
        demo: '../../node-modules/@scope/pkg/component/index',
      },
    }))
    fs.writeFileSync(path.join(targetDir, 'index.js'), 'const component = "../../node-modules/@scope/pkg/component/index.js"')

    const result = relocateNodeModulesPackages({
      distDir,
      plans: [{ packageName: '@scope/pkg', subpackages: ['pages-demo/'] }],
    })

    expect(result).toEqual({ moved: 1, removed: 1, skipped: 0 })
    expect(fs.existsSync(path.join(distDir, 'node-modules/@scope/pkg'))).toBe(false)
    // 包目录删除后，空置的作用域目录也应被回收，不留空壳。
    expect(fs.existsSync(path.join(distDir, 'node-modules/@scope'))).toBe(false)
    expect(fs.existsSync(path.join(distDir, 'pages-demo/node-modules/@scope/pkg/component/index.js'))).toBe(true)
    expect(fs.readFileSync(path.join(targetDir, 'index.json'), 'utf8')).toContain('../node-modules/@scope/pkg/component/index')
    expect(fs.readFileSync(path.join(targetDir, 'index.js'), 'utf8')).toContain('../node-modules/@scope/pkg/component/index.js')
    expect(fs.readFileSync(path.join(distDir, 'pages-demo/node-modules/@scope/pkg/component/index.js'), 'utf8'))
      .toContain('../../../../../common/vendor.js')
  })

  it('keeps relocated main copies referenced transitively from retained artifacts', () => {
    const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uniapp-relocation-'))
    temporaryDirectories.push(distDir)

    const files = {
      'node-modules/retained/index.js': 'require("../sdk/index.js")',
      'node-modules/sdk/index.js': '',
      'node-modules/sdk/index.json': '{"usingComponents":{"child":"../child/index"}}',
      'node-modules/child/index.json': '{}',
      'node-modules/unused/index.js': '',
    }
    for (const [file, content] of Object.entries(files)) {
      const target = path.join(distDir, file)
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(target, content)
    }

    // 先处理被依赖包，验证清理结果与迁移计划的顺序无关。
    const result = relocateNodeModulesPackages({
      distDir,
      plans: ['child', 'sdk', 'unused'].map(packageName => ({ packageName, subpackages: ['pages-demo'] })),
    })

    expect(result).toEqual({ moved: 3, removed: 1, skipped: 0 })
    expect(fs.existsSync(path.join(distDir, 'node-modules/sdk/index.js'))).toBe(true)
    expect(fs.existsSync(path.join(distDir, 'node-modules/child/index.json'))).toBe(true)
    expect(fs.existsSync(path.join(distDir, 'pages-demo/node-modules/child/index.json'))).toBe(true)
  })

  it('keeps the scope directory when a sibling package still lives there', () => {
    const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uniapp-relocation-'))
    temporaryDirectories.push(distDir)

    fs.mkdirSync(path.join(distDir, 'node-modules/@scope/pkg/component'), { recursive: true })
    fs.mkdirSync(path.join(distDir, 'node-modules/@scope/sibling'), { recursive: true })
    fs.writeFileSync(path.join(distDir, 'node-modules/@scope/pkg/component/index.js'), '')
    fs.writeFileSync(path.join(distDir, 'node-modules/@scope/sibling/index.js'), '')

    const result = relocateNodeModulesPackages({
      distDir,
      plans: [{ packageName: '@scope/pkg', subpackages: ['pages-demo'] }],
    })

    expect(result).toEqual({ moved: 1, removed: 1, skipped: 0 })
    expect(fs.existsSync(path.join(distDir, 'node-modules/@scope/pkg'))).toBe(false)
    // 同作用域下仍有其它包，作用域目录必须保留。
    expect(fs.existsSync(path.join(distDir, 'node-modules/@scope/sibling/index.js'))).toBe(true)
    expect(fs.existsSync(path.join(distDir, 'node-modules/@scope'))).toBe(true)
  })

  it('copies the static artifact dependency closure for a relocation plan', () => {
    const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uniapp-relocation-'))
    temporaryDirectories.push(distDir)

    fs.mkdirSync(path.join(distDir, 'node-modules/@scope/a/component'), { recursive: true })
    fs.mkdirSync(path.join(distDir, 'node-modules/b/component'), { recursive: true })
    fs.writeFileSync(path.join(distDir, 'node-modules/@scope/a/component/index.json'), JSON.stringify({
      usingComponents: { dependency: '../../../b/component/index' },
    }))
    fs.writeFileSync(path.join(distDir, 'node-modules/b/component/index.js'), '')

    const result = relocateNodeModulesPackages({
      distDir,
      plans: [{
        packageName: '@scope/a',
        subpackages: ['pages-demo'],
        dependencies: 'static',
      }],
    })

    expect(result).toEqual({ moved: 2, removed: 2, skipped: 0 })
    expect(fs.existsSync(path.join(distDir, 'pages-demo/node-modules/@scope/a/component/index.json'))).toBe(true)
    expect(fs.existsSync(path.join(distDir, 'pages-demo/node-modules/b/component/index.js'))).toBe(true)
  })

  it('removes the main copy when references only live inside a nested subpackage root', () => {
    const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uniapp-relocation-'))
    temporaryDirectories.push(distDir)

    const sourceDir = path.join(distDir, 'node-modules/@scope/pkg/component')
    const nestedSubpackage = 'xiaoe-decoration/packages/basic'
    const targetDir = path.join(distDir, nestedSubpackage, 'components')
    fs.mkdirSync(sourceDir, { recursive: true })
    fs.mkdirSync(targetDir, { recursive: true })
    fs.mkdirSync(path.join(distDir, 'common'), { recursive: true })
    fs.writeFileSync(path.join(distDir, 'common/vendor.js'), '')
    fs.writeFileSync(path.join(sourceDir, 'index.js'), 'require("../../../../common/vendor.js")')
    // 引用来自嵌套分包内部（而非主包），不应阻止主包副本清理。
    fs.writeFileSync(path.join(targetDir, 'index.json'), JSON.stringify({
      usingComponents: { demo: '../../node-modules/@scope/pkg/component/index' },
    }))

    const result = relocateNodeModulesPackages({
      distDir,
      plans: [{ packageName: '@scope/pkg', subpackages: [nestedSubpackage] }],
    })

    expect(result).toEqual({ moved: 1, removed: 1, skipped: 0 })
    expect(fs.existsSync(path.join(distDir, 'node-modules/@scope/pkg'))).toBe(false)
    expect(fs.existsSync(path.join(distDir, nestedSubpackage, 'node-modules/@scope/pkg/component/index.js'))).toBe(true)
  })

  it('rewrites absolute node-modules component references without leaving a leading slash', () => {
    const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uniapp-relocation-'))
    temporaryDirectories.push(distDir)

    fs.mkdirSync(path.join(distDir, 'node-modules/pkg/component'), { recursive: true })
    fs.mkdirSync(path.join(distDir, 'pages-demo/components'), { recursive: true })
    fs.writeFileSync(path.join(distDir, 'node-modules/pkg/component/index.js'), '')
    fs.writeFileSync(path.join(distDir, 'pages-demo/components/index.json'), JSON.stringify({
      usingComponents: {
        demo: '/node-modules/pkg/component/index',
      },
    }))

    relocateNodeModulesPackages({
      distDir,
      plans: [{ packageName: 'pkg', subpackages: ['pages-demo'] }],
    })

    expect(JSON.parse(fs.readFileSync(path.join(distDir, 'pages-demo/components/index.json'), 'utf8'))).toEqual({
      usingComponents: {
        demo: '../node-modules/pkg/component/index',
      },
    })
  })
})
