import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { analyzeWechatArtifacts, measureWechatSize } from './artifact-analysis'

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

  it('can skip optional official tool discovery for fast local previews', async () => {
    const report = await analyzeWechatArtifacts({ artifactDir: createArtifactFixture(), inspectOfficialTools: false })

    expect(report.officialTools).toEqual([])
  })

  it('uses estimated measurement when the project private key is missing', async () => {
    const artifactDir = createArtifactFixture()

    const report = await measureWechatSize({
      projectDir: artifactDir,
      artifactDir,
      stage: 'before',
      officialMeasure: async () => ({ totals: { size: 1, fileCount: 1 }, packages: [] }),
    })

    expect(report.measurement).toBe('estimated')
    expect(report.stage).toBe('before')
    expect(report.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'PRIVATE_KEY_MISSING' }),
    ]))
    expect(report.diagnostics.join(' ')).not.toContain(artifactDir)
  })

  it('uses official measurement and reads appid and project directory from project config', async () => {
    const artifactDir = createArtifactFixture()
    fs.writeFileSync(path.join(artifactDir, 'privatekey'), 'not-a-real-key')
    fs.writeFileSync(path.join(artifactDir, 'project.config.json'), JSON.stringify({ appid: 'wx-test-app' }))

    const report = await measureWechatSize({
      projectDir: artifactDir,
      artifactDir,
      stage: 'after',
      officialMeasure: async (options) => {
        expect(options.appid).toBe('wx-test-app')
        expect(options.projectDir).toBe(artifactDir)
        return { totals: { size: 10, fileCount: 2 }, packages: [{ root: 'main', size: 10, fileCount: 2 }] }
      },
    })

    expect(report.measurement).toBe('official')
    expect(report.appid).toBe('wx-test-app')
    expect(report.projectDir).toBe(artifactDir)
    expect(report.totals.size).toBe(10)
  })

  it('falls back to an estimated result with a redacted official failure reason', async () => {
    const artifactDir = createArtifactFixture()
    fs.writeFileSync(path.join(artifactDir, 'privatekey'), 'not-a-real-key')
    fs.writeFileSync(path.join(artifactDir, 'project.config.json'), JSON.stringify({ appid: 'wx-secret-app' }))

    const report = await measureWechatSize({
      projectDir: artifactDir,
      artifactDir,
      stage: 'before',
      officialMeasure: async () => {
        throw new Error(`upload failed for ${artifactDir} privatekey=super-secret token=abc`)
      },
    })

    expect(report.measurement).toBe('estimated')
    expect(report.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'OFFICIAL_MEASUREMENT_FAILED' }),
    ]))
    expect(JSON.stringify(report)).not.toContain('super-secret')
    expect(JSON.stringify(report)).not.toContain('token=abc')
    expect(report.diagnostics.find(item => item.code === 'OFFICIAL_MEASUREMENT_FAILED')?.message).not.toContain(artifactDir)
  })
})
