import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { configureVueCompiler, getVueCompiler, resetVueCompilerForTest } from './compiler'

const temporaryDirectories: string[] = []

afterEach(() => {
  resetVueCompilerForTest()
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

describe('configureVueCompiler', () => {
  it('resolves @vue/compiler-sfc from the Vite project root', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-optimizer-vue-host-'))
    temporaryDirectories.push(root)
    fs.mkdirSync(path.join(root, 'node_modules/@vue/compiler-sfc'), { recursive: true })
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"host"}\n')
    fs.writeFileSync(path.join(root, 'node_modules/@vue/compiler-sfc/package.json'), '{"main":"index.cjs"}\n')
    fs.writeFileSync(path.join(root, 'node_modules/@vue/compiler-sfc/index.cjs'), 'exports.parse = () => ({ descriptor: {}, errors: [] })\n')

    configureVueCompiler(root)

    expect(getVueCompiler().parse('')).toEqual({ descriptor: {}, errors: [] })
  })
})
