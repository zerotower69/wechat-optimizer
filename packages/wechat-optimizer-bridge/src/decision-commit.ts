import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export type DecisionReportStatus = 'fresh' | 'stale' | 'missing' | 'unknown'

export interface DecisionPreviewInput {
  projectRoot: string
  reportId: string
  revision: string
  reportStatus: DecisionReportStatus
  measurement: 'official' | 'estimated'
  files: Readonly<Record<string, string>>
  decisions: readonly unknown[]
  budgetConclusion?: string
}

export interface DecisionFilePreview {
  path: string
  action: 'create' | 'update'
  sha256: string
  bytes: number
  diff: string
}

export interface DecisionPreview {
  token: string
  reportId: string
  revision: string
  measurement: 'official' | 'estimated'
  budgetConclusion: string
  files: DecisionFilePreview[]
  trailers: string[]
  destructive: true
  expiresAt: string
  contents: Readonly<Record<string, string>>
}

export interface DecisionCommitOptions {
  projectRoot: string
  preview: DecisionPreview
  token: string
  reportId: string
  revision: string
  reportStatus: DecisionReportStatus
  runGit?: (args: string[]) => string
}

const CONFIG_FILE = /^(?:inspector\.config\.(?:ts|mts|mjs|js|json)|\.inspector\/[^/]+\.json)$/
const consumedTokens = new Set<string>()
const registeredPreviews = new Map<string, DecisionPreview>()

export function createDecisionPreview(input: DecisionPreviewInput): DecisionPreview {
  if (input.reportStatus !== 'fresh')
    throw new Error('Decision preview requires a fresh report.')
  if (!input.reportId || !input.revision)
    throw new Error('Decision preview requires reportId and revision.')
  const files = Object.entries(input.files).map(([filePath, content]) => {
    validateConfigPath(filePath)
    const absolutePath = path.resolve(input.projectRoot, filePath)
    if (!absolutePath.startsWith(`${path.resolve(input.projectRoot)}${path.sep}`))
      throw new Error(`Decision file escapes project root: ${filePath}`)
    const exists = fs.existsSync(absolutePath)
    return {
      path: filePath,
      action: exists ? 'update' as const : 'create' as const,
      sha256: createHash('sha256').update(content).digest('hex'),
      bytes: Buffer.byteLength(content),
      diff: createDiff(exists ? fs.readFileSync(absolutePath, 'utf8') : '', content, filePath),
    }
  })
  const preview = {
    token: randomBytes(24).toString('hex'),
    reportId: input.reportId,
    revision: input.revision,
    measurement: input.measurement,
    budgetConclusion: input.budgetConclusion ?? (input.measurement === 'official' ? 'Awaiting budget verification.' : 'Static estimate only; no measured savings claimed.'),
    files,
    trailers: [`Optimizer-Report: ${input.reportId}`, `Optimizer-Revision: ${input.revision}`, `Optimizer-Measurement: ${input.measurement}`],
    destructive: true as const,
    expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    contents: { ...input.files },
  }
  registeredPreviews.set(preview.token, preview)
  return preview
}

export function commitDecisionPreview(options: DecisionCommitOptions): { committed: true, commit: string, files: string[] } {
  if (options.token !== options.preview.token)
    throw new Error('Decision preview token is invalid.')
  if (consumedTokens.has(options.token))
    throw new Error('Decision preview token has already been used.')
  if (options.reportStatus !== 'fresh' || options.reportId !== options.preview.reportId || options.revision !== options.preview.revision)
    throw new Error('Decision preview is no longer valid for the current fresh report.')
  if (Date.parse(options.preview.expiresAt) <= Date.now())
    throw new Error('Decision preview token has expired.')
  const registered = registeredPreviews.get(options.token)
  if (!registered)
    throw new Error('Decision preview token is not registered.')
  const result = commitFiles({ ...options, preview: registered }, registered.contents)
  consumedTokens.add(options.token)
  registeredPreviews.delete(options.token)
  return result
}

export function commitDecisionPreviewWithFiles(options: DecisionCommitOptions & { contents: Readonly<Record<string, string>> }): { committed: true, commit: string, files: string[] } {
  if (options.token !== options.preview.token)
    throw new Error('Decision preview token is invalid.')
  if (consumedTokens.has(options.token))
    throw new Error('Decision preview token has already been used.')
  if (options.reportStatus !== 'fresh' || options.reportId !== options.preview.reportId || options.revision !== options.preview.revision)
    throw new Error('Decision preview is no longer valid for the current fresh report.')
  if (Date.parse(options.preview.expiresAt) <= Date.now())
    throw new Error('Decision preview token has expired.')
  const registered = registeredPreviews.get(options.token)
  if (!registered)
    throw new Error('Decision preview token is not registered.')
  const result = commitFiles({ ...options, preview: registered }, registered.contents)
  consumedTokens.add(options.token)
  registeredPreviews.delete(options.token)
  return result
}

function commitFiles(options: DecisionCommitOptions, contents: Readonly<Record<string, string>>): { committed: true, commit: string, files: string[] } {
  const root = path.resolve(options.projectRoot)
  const files = options.preview.files.map((file) => {
    validateConfigPath(file.path)
    const content = contents[file.path]
    if (typeof content !== 'string' || createHash('sha256').update(content).digest('hex') !== file.sha256)
      throw new Error(`Decision content does not match preview for ${file.path}.`)
    const absolute = path.resolve(root, file.path)
    fs.mkdirSync(path.dirname(absolute), { recursive: true })
    fs.writeFileSync(absolute, content, 'utf8')
    return file.path
  })
  const runGit = options.runGit ?? (args => execFileSync('git', args, { cwd: root, encoding: 'utf8' }))
  runGit(['add', '--', ...files])
  const message = `chore(optimizer): apply strategy decisions\n\n${options.preview.trailers.join('\n')}`
  const commit = runGit(['commit', '-m', message]).trim()
  return { committed: true, commit, files }
}

function validateConfigPath(filePath: string) {
  if (!CONFIG_FILE.test(filePath) || path.isAbsolute(filePath) || filePath.includes('..') || filePath.includes('\\'))
    throw new Error(`Only optimizer config files may be committed: ${filePath}`)
}

function createDiff(before: string, after: string, filePath: string): string {
  return [`--- a/${filePath}`, `+++ b/${filePath}`, ...after.split('\n').map(line => `+${line}`)].join('\n')
}
