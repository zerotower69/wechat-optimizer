import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { analyzeWechatArtifacts } from './artifact-analysis'

const temporaryDirectories: string[] = []

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

function createArtifactFixture() {
  const artifactDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wechat-artifact-analyzer-'))
  temporaryDirectories.push(artifactDir)
  fs.mkdirSync(path.join(artifactDir, 'pages-client'), { recursive: true })
  fs.mkdirSync(path.join(artifactDir, 'pages-decoration-ecommerce/common'), { recursive: true })
  fs.writeFileSync(path.join(artifactDir, 'app.json'), JSON.stringify({
    pages: ['pages-client/index'],
    subpackages: [{ root: 'pages-decoration-ecommerce', pages: ['index'] }],
  }))
  fs.writeFileSync(path.join(artifactDir, 'app.js'), 'main')
  fs.writeFileSync(path.join(artifactDir, 'pages-client/index.js'), 'client')
  fs.writeFileSync(path.join(artifactDir, 'pages-decoration-ecommerce/index.js'), 'decoration')
  fs.writeFileSync(path.join(artifactDir, 'pages-decoration-ecommerce/common/vendor.js'), 'vendor')
  return artifactDir
}

describe('analyzeWechatArtifacts', () => {
  it('groups artifact files by app package and declared subpackage root', async () => {
    const report = await analyzeWechatArtifacts({ artifactDir: createArtifactFixture() })

    expect(report.appJson.subpackages).toEqual(['pages-decoration-ecommerce'])
    expect(report.source).toBe('wechat-artifact')
    expect(report.mainPackage?.root).toBe('main')
    expect(report.subpackages.map(item => item.root)).toEqual(['pages-decoration-ecommerce'])
    expect(report.packages.map(item => item.root)).toEqual(['main', 'pages-decoration-ecommerce'])
    expect(report.packages[0]).toMatchObject({ scope: 'main', fileCount: 3 })
    expect(report.packages[1]).toMatchObject({ scope: 'subpackage', fileCount: 2 })
    expect(report.totals.fileCount).toBe(5)
  })

  it('supports the camel-case subPackages app.json field', async () => {
    const artifactDir = createArtifactFixture()
    const appJsonPath = path.join(artifactDir, 'app.json')
    const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8')) as Record<string, unknown>
    appJson.subPackages = appJson.subpackages
    delete appJson.subpackages
    fs.writeFileSync(appJsonPath, JSON.stringify(appJson))

    const report = await analyzeWechatArtifacts({ artifactDir })

    expect(report.appJson.subpackages).toEqual(['pages-decoration-ecommerce'])
  })
})
