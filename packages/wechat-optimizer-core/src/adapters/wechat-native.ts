import type { AdapterDetection, AnalysisPlan, ProjectAdapter } from '../adapter'
import type { AnalysisProject } from '../project'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

function readJson(root: string, filename: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(fs.readFileSync(path.join(root, filename), 'utf8'))
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
  }
  catch {
    return undefined
  }
}

export const WechatNativeAdapter: ProjectAdapter = {
  id: 'wechat-native',
  version: '1.0.0',
  detect(project: AnalysisProject): AdapterDetection {
    const projectConfig = readJson(project.root, 'project.config.json')
    const appConfig = readJson(project.root, 'app.json')
    if (!projectConfig && !appConfig)
      return { confidence: 0, reasons: [] }
    const appid = typeof projectConfig?.appid === 'string' ? projectConfig.appid : undefined
    const miniprogramRoot = typeof projectConfig?.miniprogramRoot === 'string' ? projectConfig.miniprogramRoot : undefined
    const diagnostics = []
    if (!appid)
      diagnostics.push({ kind: 'adapter-settings-missing', level: 'warning' as const, message: 'WeChat native project is missing project.config.json appid.' })
    if (!miniprogramRoot)
      diagnostics.push({ kind: 'adapter-settings-missing', level: 'warning' as const, message: 'WeChat native project is missing project.config.json miniprogramRoot.' })
    if (!Array.isArray(appConfig?.pages) || !appConfig.pages.length)
      diagnostics.push({ kind: 'adapter-settings-missing', level: 'warning' as const, message: 'WeChat native project must define app.json pages for both baseline and optimized stages.' })
    const configFiles = ['inspector.config.ts', 'inspector.config.mts', 'inspector.config.mjs', 'inspector.config.js']
    const hasTwoStageSettings = configFiles.some((filename) => {
      try {
        const content = fs.readFileSync(path.join(project.root, filename), 'utf8')
        return /baseline/.test(content) && /optimized/.test(content)
      }
      catch {
        return false
      }
    })
    if (!hasTwoStageSettings)
      diagnostics.push({ kind: 'adapter-settings-missing', level: 'warning' as const, message: 'WeChat native adapter requires baseline and optimized build settings.' })
    return {
      confidence: appid && miniprogramRoot ? 0.9 : 0.55,
      reasons: [
        ...(projectConfig ? ['project.config.json found'] : []),
        ...(appid ? ['appid found'] : []),
        ...(miniprogramRoot ? ['miniprogramRoot found'] : []),
      ],
      diagnostics,
    }
  },
  createPlan(project: AnalysisProject): AnalysisPlan {
    const projectConfig = readJson(project.root, 'project.config.json')
    const miniprogramRoot = typeof projectConfig?.miniprogramRoot === 'string' && projectConfig.miniprogramRoot ? projectConfig.miniprogramRoot : '.'
    const command = { executable: process.platform === 'win32' ? 'npm.cmd' : 'npm', args: ['run', 'build:baseline'], shell: false as const }
    return {
      adapterId: 'wechat-native',
      adapterVersion: '1.0.0',
      projectRoot: path.resolve(project.root),
      stages: [
        { id: 'baseline', command, outputDirectory: miniprogramRoot },
        { id: 'optimized', command: { ...command, args: ['run', 'build:optimized'] }, outputDirectory: miniprogramRoot },
      ],
      metadata: { framework: 'wechat-native', appid: projectConfig?.appid, miniprogramRoot },
    }
  },
}
