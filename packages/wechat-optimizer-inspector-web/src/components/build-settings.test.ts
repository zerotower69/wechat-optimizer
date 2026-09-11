import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(new URL('./BuildSettingsPanel.tsx', import.meta.url), 'utf8')

describe('build settings form', () => {
  it('exposes both build stages, budget inputs and mutation guards', () => {
    expect(source).toContain('baseline')
    expect(source).toContain('optimized')
    expect(source).toContain('analysis.budgets')
    expect(source).toContain('allowMutations')
    expect(source).toContain('allowGitMutations')
    expect(source).toContain('当前为只读检测结果')
    expect(source).toContain('Node 运行时（NVM）')
    expect(source).toContain('configureNodeRuntime')
    expect(source).toContain('安装并使用此版本')
  })
})
