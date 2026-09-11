import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { runBackupScript } from './pack-local-backup.mjs'

function createConsumer() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-backup-consumer-'))
  fs.writeFileSync(path.join(directory, 'package.json'), '{"name":"temporary-consumer"}\n')
  return directory
}

test('backup manifest contains package tarballs and versions', () => {
  const projectRoot = createConsumer()
  try {
    const result = runBackupScript({
      projectRoot,
      packages: ['@kaitow/wechat-optimizer'],
      timestamp: 'test-run',
      skipBuild: true,
    })
    assert.equal(result.manifest.packages['@kaitow/wechat-optimizer'].version, '1.0.0')
    assert.ok(result.manifest.packages['@kaitow/wechat-optimizer'].tarball.endsWith('.tgz'))
    assert.ok(fs.existsSync(path.join(result.directory, result.manifest.packages['@kaitow/wechat-optimizer'].tarball)))
    assert.ok(fs.existsSync(path.join(result.directory, 'backup.manifest.json')))
    const readme = fs.readFileSync(path.join(result.directory, 'README.md'), 'utf8')
    assert.match(readme, /pnpm add --save-dev \.\/vendor\/zero-wechat-local-packages\/test-run\//)
  }
  finally {
    fs.rmSync(projectRoot, { recursive: true, force: true })
  }
})

test('backup refuses a project root without package.json', () => {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-backup-invalid-'))
  try {
    assert.throws(() => runBackupScript({ projectRoot }), /package\.json is missing/)
  }
  finally {
    fs.rmSync(projectRoot, { recursive: true, force: true })
  }
})

test('disabled optimizer control does not add business options to vite config', () => {
  const projectRoot = createConsumer()
  try {
    const viteConfig = [
      'import Optimization from \'@kaitow/wechat-optimizer\'',
      '',
      'export default {',
      '  plugins: [',
      '    Optimization({',
      '      enabled: process.env.ZERO_WECHAT_OPTIMIZER === \'true\',',
      '      configFile: \'inspector.config.ts\',',
      '    }),',
      '  ],',
      '}',
      '',
    ].join('\n')
    fs.writeFileSync(path.join(projectRoot, 'vite.config.mts'), viteConfig)
    const source = fs.readFileSync(path.join(projectRoot, 'vite.config.mts'), 'utf8')
    assert.doesNotMatch(source, /Optimization\(\{[\s\S]*dependencies:/)
    assert.doesNotMatch(source, /Optimization\(\{[\s\S]*mainPackage:/)
    assert.doesNotMatch(source, /Optimization\(\{[\s\S]*features:/)
  }
  finally {
    fs.rmSync(projectRoot, { recursive: true, force: true })
  }
})
