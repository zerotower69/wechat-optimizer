import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { getStatePath } from './link-utils.mjs'

const sourceImports = [
  '\'./plugins/vite-wechat-optimizer/src/index\'',
  '\'./plugins/vite-wechat-optimizer/src/utils/uniapp\'',
]

const packageImports = [
  '\'@uni-ku/bundle-optimizer\'',
  '\'@kaitow/wechat-optimizer\'',
]

// 历史一键迁移（source -> package）使用的替换目标，保持与旧流程一致。
const switchTargetImport = '\'@uni-ku/bundle-optimizer\''

export function getConsumerConfigPath(appDirectory) {
  const candidates = ['vite.config.mts', 'vite.config.ts']
    .map(filename => path.join(appDirectory, filename))
  return candidates.find(filename => fs.existsSync(filename))
}

export function hashContent(content) {
  return crypto.createHash('sha256').update(content).digest('hex')
}

export function getConsumerEntryStatePath(workspaceRoot, appDirectory) {
  return getStatePath(workspaceRoot, appDirectory, '@uni-ku/bundle-optimizer-entry')
}

export function inspectConsumerEntry(configPath) {
  const content = fs.readFileSync(configPath, 'utf8')
  const sourceImportCount = sourceImports.reduce((count, sourceImport) => count + content.split(sourceImport).length - 1, 0)
  const packageImportCount = packageImports.reduce((count, packageImport) => count + content.split(packageImport).length - 1, 0)
  return {
    configPath,
    sourceImportCount,
    packageImportCount,
    mode: sourceImportCount > 0 && packageImportCount === 0
      ? 'source'
      : sourceImportCount === 0 && packageImportCount > 0
        ? 'package'
        : 'mixed-or-unknown',
    content,
  }
}

export function switchConsumerEntry(workspaceRoot, appDirectory) {
  const configPath = getConsumerConfigPath(appDirectory)
  if (!configPath) {
    throw new Error(`vite.config.mts or vite.config.ts was not found: ${appDirectory}`)
  }
  const inspected = inspectConsumerEntry(configPath)
  if (inspected.mode === 'package') {
    return { changed: false, configPath, message: 'Consumer already imports @uni-ku/bundle-optimizer.' }
  }
  if (inspected.mode !== 'source') {
    throw new Error(`Consumer entry is not safe to switch automatically: ${configPath}`)
  }

  const statePath = getConsumerEntryStatePath(workspaceRoot, appDirectory)
  if (fs.existsSync(statePath)) {
    throw new Error(`Existing consumer-entry backup found; restore it before switching again: ${statePath}`)
  }
  const modifiedContent = sourceImports.reduce((content, sourceImport) => content.split(sourceImport).join(switchTargetImport), inspected.content)
  fs.mkdirSync(path.dirname(statePath), { recursive: true })
  fs.writeFileSync(statePath, `${JSON.stringify({
    schemaVersion: 1,
    appDirectory,
    configPath,
    originalContent: inspected.content,
    originalHash: hashContent(inspected.content),
    modifiedHash: hashContent(modifiedContent),
    createdAt: new Date().toISOString(),
  }, null, 2)}\n`)
  fs.writeFileSync(configPath, modifiedContent)
  return { changed: true, configPath, statePath }
}

export function restoreConsumerEntry(workspaceRoot, appDirectory) {
  const statePath = getConsumerEntryStatePath(workspaceRoot, appDirectory)
  if (!fs.existsSync(statePath)) {
    throw new Error(`No consumer-entry backup found: ${statePath}`)
  }
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'))
  if (path.resolve(state.appDirectory) !== path.resolve(appDirectory)) {
    throw new Error(`Backup belongs to another consumer directory: ${state.appDirectory}`)
  }
  const currentContent = fs.readFileSync(state.configPath, 'utf8')
  if (hashContent(currentContent) !== state.modifiedHash) {
    throw new Error(`Consumer config changed after switching; refusing to restore automatically: ${state.configPath}`)
  }
  fs.writeFileSync(state.configPath, state.originalContent)
  fs.unlinkSync(statePath)
  return { configPath: state.configPath }
}
