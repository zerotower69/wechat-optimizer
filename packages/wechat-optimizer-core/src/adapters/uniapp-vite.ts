import type { AdapterDetection, AnalysisPlan, ProjectAdapter } from '../adapter'
import type { AnalysisProject } from '../project'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const viteConfigNames = ['vite.config.ts', 'vite.config.mts', 'vite.config.js', 'vite.config.mjs']

function readViteEvidence(root: string): string[] {
  return viteConfigNames.flatMap((filename) => {
    const filenamePath = path.join(root, filename)
    if (!fs.existsSync(filenamePath))
      return []
    const content = fs.readFileSync(filenamePath, 'utf8')
    return content.includes('@dcloudio/vite-plugin-uni') ? [filename] : []
  })
}

function resolveUniExecutable(root: string): string {
  const executable = path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'uni.cmd' : 'uni')
  return executable
}

export const UniAppViteAdapter: ProjectAdapter = {
  id: 'uniapp-vite',
  version: '1.0.0',
  detect(project: AnalysisProject): AdapterDetection {
    const evidence = readViteEvidence(project.root)
    if (!evidence.length)
      return { confidence: 0, reasons: [] }
    const executable = resolveUniExecutable(project.root)
    return {
      confidence: 0.95,
      reasons: [`${evidence[0]} imports @dcloudio/vite-plugin-uni`, 'uni-app Vite build detected'],
      diagnostics: [
        ...(fs.existsSync(executable) ? [] : [{ kind: 'adapter-tool-missing', level: 'warning' as const, message: `Local uni executable was not found at ${path.relative(project.root, executable)}.` }]),
        ...((project.packageManager ?? detectPackageManagerFromRoot(project.root)) ? [] : [{ kind: 'package-manager-missing', level: 'warning' as const, message: 'No pnpm, yarn, npm, or bun lockfile was found.' }]),
      ],
    }
  },
  createPlan(project: AnalysisProject): AnalysisPlan {
    const executable = resolveUniExecutable(project.root)
    const outputDirectory = 'dist/build/mp-weixin'
    const command = { executable, args: ['build', '-p', 'mp-weixin'], shell: false as const }
    return {
      adapterId: 'uniapp-vite',
      adapterVersion: '1.0.0',
      projectRoot: path.resolve(project.root),
      stages: [
        { id: 'baseline', command, outputDirectory, environment: { ZERO_WECHAT_OPTIMIZER: 'false' } },
        { id: 'optimized', command: { ...command }, outputDirectory, environment: { ZERO_WECHAT_OPTIMIZER: 'true' } },
      ],
      metadata: { packageManager: project.packageManager ?? detectPackageManagerFromRoot(project.root), framework: 'uni-app', platform: 'mp-weixin' },
    }
  },
}

function detectPackageManagerFromRoot(root: string): AnalysisProject['packageManager'] {
  if (fs.existsSync(path.join(root, 'pnpm-lock.yaml')))
    return 'pnpm'
  if (fs.existsSync(path.join(root, 'yarn.lock')))
    return 'yarn'
  if (fs.existsSync(path.join(root, 'bun.lockb')) || fs.existsSync(path.join(root, 'bun.lock')))
    return 'bun'
  if (fs.existsSync(path.join(root, 'package-lock.json')))
    return 'npm'
  return undefined
}
