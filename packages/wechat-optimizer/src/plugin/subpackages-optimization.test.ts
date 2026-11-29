import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ParseOptions } from '../common/ParseOptions'
import { SubPackagesOptimization } from './subpackages-optimization'

const temporaryDirectories: string[] = []
const originalEnvironment = {
  VITE_ROOT_DIR: process.env.VITE_ROOT_DIR,
  UNI_INPUT_DIR: process.env.UNI_INPUT_DIR,
  UNI_OUTPUT_DIR: process.env.UNI_OUTPUT_DIR,
  UNI_PLATFORM: process.env.UNI_PLATFORM,
}

afterEach(() => {
  for (const [key, value] of Object.entries(originalEnvironment)) {
    if (value === undefined)
      delete process.env[key as keyof typeof originalEnvironment]
    else
      process.env[key as keyof typeof originalEnvironment] = value
  }
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

describe('subpackage optimization artifact groups', () => {
  it.each([true, false])('honors the manifest switch for artifact relocation (%s)', (enabled) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'uniapp-artifact-plugin-'))
    temporaryDirectories.push(root)
    const inputDir = path.join(root, 'src')
    const outputDir = path.join(root, 'dist')
    fs.mkdirSync(path.join(outputDir, 'wxcomponents/sdk'), { recursive: true })
    fs.mkdirSync(path.join(outputDir, 'pages/index'), { recursive: true })
    fs.mkdirSync(inputDir, { recursive: true })
    fs.writeFileSync(path.join(inputDir, 'manifest.json'), JSON.stringify({
      'mp-weixin': { optimization: { subPackages: enabled } },
    }))
    fs.writeFileSync(path.join(inputDir, 'pages.json'), JSON.stringify({
      pages: [{ path: 'pages/index/index' }],
    }))
    fs.writeFileSync(path.join(outputDir, 'app.json'), JSON.stringify({
      pages: ['pages/index/index'],
    }))
    fs.writeFileSync(path.join(outputDir, 'wxcomponents/sdk/index.js'), '')
    fs.writeFileSync(path.join(outputDir, 'pages/index/index.json'), JSON.stringify({
      usingComponents: { sdk: '/wxcomponents/sdk/index' },
    }))
    process.env.UNI_INPUT_DIR = inputDir
    process.env.UNI_OUTPUT_DIR = outputDir
    process.env.UNI_PLATFORM = 'mp-weixin'
    process.env.VITE_ROOT_DIR = root

    const options = new ParseOptions({
      artifacts: {
        groups: [{ id: 'sdk', paths: ['wxcomponents/sdk'] }],
      },
    }).optimizer
    const plugin = SubPackagesOptimization(false, options, { debug: [], summary: false })

    ;(plugin.buildStart as () => void)()
    ;(plugin.closeBundle as () => void)()

    expect(fs.existsSync(path.join(outputDir, 'wxcomponents/sdk'))).toBe(!enabled)
    if (!enabled) {
      expect(JSON.parse(fs.readFileSync(path.join(outputDir, 'app.json'), 'utf8')).subPackages).toBeUndefined()
      return
    }

    expect(fs.existsSync(path.join(outputDir, 'pages-sdk/wxcomponents/sdk/index.js'))).toBe(true)
    expect(fs.readFileSync(path.join(outputDir, 'pages/index/index.json'), 'utf8')).toContain('/pages-sdk/wxcomponents/sdk/index')
    expect(JSON.parse(fs.readFileSync(path.join(outputDir, 'app.json'), 'utf8')).subPackages).toContainEqual({
      root: 'pages-sdk',
      pages: ['__bundle_optimizer__/index'],
    })
  })
})
