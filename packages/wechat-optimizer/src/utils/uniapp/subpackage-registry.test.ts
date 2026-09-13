import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { applySubpackageOverlay, createSubpackageRegistry } from './subpackage-registry'

const temporaryDirectories: string[] = []

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

describe('subpackage registry', () => {
  // eslint-disable-next-line no-template-curly-in-string
  it('reuses an existing pages-${group} root and derives a new root when absent', () => {
    const registry = createSubpackageRegistry(['pages-decoration-basic'])

    expect(registry.resolveGroup('decoration-basic')).toBe('pages-decoration-basic')
    expect(registry.resolveGroup('decoration-ecommerce')).toBe('pages-decoration-ecommerce')
    registry.addPackage('decoration-ecommerce', '@xiaoe/shop-decoration-ecommerce')

    expect(registry.records()).toEqual([
      { groupId: 'decoration-basic', root: 'pages-decoration-basic', status: 'reused', packages: [] },
      { groupId: 'decoration-ecommerce', root: 'pages-decoration-ecommerce', status: 'added', packages: ['@xiaoe/shop-decoration-ecommerce'] },
    ])
  })

  it('reuses an explicit nested subpackage root when adding packages to the same group', () => {
    const registry = createSubpackageRegistry(['xiaoe-decoration/packages/basic'])

    // 策略 resolve 阶段：groupId 是逻辑名，显式 root 指向嵌套装修分包。
    expect(registry.resolveGroup('uview', 'xiaoe-decoration/packages/basic')).toBe('xiaoe-decoration/packages/basic')
    // addPackage 只拿到 groupId（没有 explicitRoot），必须复用已解析的嵌套 root，
    // 而不是 deriveRoot 成 pages-uview（那会与首次解析冲突）。
    registry.addPackage('uview', '@xiaoe/uview')

    expect(registry.records()).toEqual([
      { groupId: 'uview', root: 'xiaoe-decoration/packages/basic', status: 'reused', packages: ['@xiaoe/uview'] },
    ])
  })

  it('writes only automatically added groups to the generated app.json', () => {
    const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uniapp-optimizer-pages-'))
    temporaryDirectories.push(distDir)
    fs.writeFileSync(path.join(distDir, 'app.json'), JSON.stringify({
      pages: ['pages/index/index'],
      subPackages: [{ root: 'pages-existing', pages: ['index/index'] }],
    }))

    const result = applySubpackageOverlay(distDir, [{
      groupId: 'decoration-basic',
      root: 'pages-decoration-basic',
      status: 'added',
      packages: ['@xiaoe/basic', '@xiaoe/shared'],
    }])

    expect(result.updated).toBe(true)
    expect(JSON.parse(fs.readFileSync(path.join(distDir, 'app.json'), 'utf8')).subPackages).toContainEqual({
      root: 'pages-decoration-basic',
      pages: ['__bundle_optimizer__/index'],
    })
    expect(fs.existsSync(path.join(distDir, 'pages-decoration-basic/__bundle_optimizer__/index.js'))).toBe(true)
  })

  it('keeps source roots when resetting between builds', () => {
    const registry = createSubpackageRegistry(['pages-existing'])
    registry.resolveGroup('existing')
    registry.resolveGroup('generated')

    registry.reset()

    expect([...registry.knownRoots].sort()).toEqual(['pages-existing'])
    expect(registry.records()).toEqual([])
    expect(registry.resolveGroup('generated')).toBe('pages-generated')
    expect(registry.records()[0]).toMatchObject({ status: 'added' })
  })
})
