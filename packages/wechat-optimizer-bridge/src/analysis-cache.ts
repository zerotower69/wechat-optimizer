import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { optimizerReportCacheDirectory } from '@kaitow/wechat-optimizer-core'

export type AnalysisCacheStatus = 'fresh' | 'stale' | 'unknown' | 'missing'

export interface AnalysisCachePointer {
  taskId: string
  fingerprint: string
  publishedAt?: string
  reportGeneratedAt?: string
}

export interface AnalysisCachePublishInput {
  taskId: string
  fingerprint: string
  report: unknown
  files: Readonly<Record<string, unknown>>
}

export class AnalysisCache {
  readonly directory: string
  private forcedStatus?: Exclude<AnalysisCacheStatus, 'missing'>

  constructor(root: string, directory = optimizerReportCacheDirectory) {
    this.directory = path.resolve(root, directory)
  }

  runDirectory(taskId: string): string {
    return path.join(this.directory, 'runs', taskId)
  }

  loadCurrent(): AnalysisCachePointer | undefined {
    return readJson<AnalysisCachePointer>(path.join(this.directory, 'current.json'))
  }

  getStatus(fingerprint?: string): { status: AnalysisCacheStatus, current?: AnalysisCachePointer } {
    const current = this.loadCurrent()
    if (!current)
      return { status: 'missing' }
    if (this.forcedStatus)
      return { status: this.forcedStatus, current }
    if (!fingerprint)
      return { status: 'unknown', current }
    return { status: current.fingerprint === fingerprint ? 'fresh' : 'stale', current }
  }

  markStale(): void {
    this.forcedStatus = 'stale'
  }

  markUnknown(): void {
    this.forcedStatus = 'unknown'
  }

  publish(input: AnalysisCachePublishInput): AnalysisCachePointer {
    const runDirectory = this.runDirectory(input.taskId)
    const temporaryDirectory = `${runDirectory}.${process.pid}.${Date.now()}.tmp`
    fs.mkdirSync(path.dirname(runDirectory), { recursive: true })
    fs.rmSync(temporaryDirectory, { recursive: true, force: true })
    fs.mkdirSync(temporaryDirectory, { recursive: true })
    try {
      const files = { ...input.files, 'analysis-report.json': input.report }
      for (const [filename, value] of Object.entries(files)) {
        if (filename.includes('/') || filename.includes('..'))
          throw new Error(`Invalid analysis cache filename: ${filename}`)
        writeJson(path.join(temporaryDirectory, filename), value)
      }
      fsyncDirectory(temporaryDirectory)
      replaceRunDirectory(temporaryDirectory, runDirectory)
      fsyncDirectory(path.dirname(runDirectory))
      const publishedAt = new Date().toISOString()
      const reportGeneratedAt = readGeneratedAt(input.report)
      const current = this.loadCurrent()
      const pointer = {
        taskId: input.taskId,
        fingerprint: input.fingerprint,
        publishedAt,
        ...(reportGeneratedAt ? { reportGeneratedAt } : {}),
      }
      const shouldPromote = !current?.reportGeneratedAt
        || !reportGeneratedAt
        || reportGeneratedAt >= current.reportGeneratedAt
      if (shouldPromote)
        writeJsonAtomic(path.join(this.directory, 'current.json'), pointer)
      this.forcedStatus = undefined
      return pointer
    }
    catch (error) {
      fs.rmSync(temporaryDirectory, { recursive: true, force: true })
      throw error
    }
  }

  abortRun(taskId: string, _reason: 'failed' | 'cancelled'): void {
    fs.rmSync(this.runDirectory(taskId), { recursive: true, force: true })
  }
}

function replaceRunDirectory(temporaryDirectory: string, runDirectory: string): void {
  const backupDirectory = `${runDirectory}.${process.pid}.${Date.now()}.bak`
  const hadExistingRun = fs.existsSync(runDirectory)
  if (hadExistingRun)
    fs.renameSync(runDirectory, backupDirectory)
  try {
    fs.renameSync(temporaryDirectory, runDirectory)
    if (hadExistingRun)
      fs.rmSync(backupDirectory, { recursive: true, force: true })
  }
  catch (error) {
    fs.rmSync(runDirectory, { recursive: true, force: true })
    if (hadExistingRun && fs.existsSync(backupDirectory))
      fs.renameSync(backupDirectory, runDirectory)
    throw error
  }
}

function writeJson(filename: string, value: unknown): void {
  const file = fs.openSync(filename, 'w', 0o600)
  try {
    fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
    fs.fsyncSync(file)
  }
  finally {
    fs.closeSync(file)
  }
}

function writeJsonAtomic(filename: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filename), { recursive: true })
  const temporary = `${filename}.${process.pid}.${Date.now()}.tmp`
  try {
    writeJson(temporary, value)
    fs.renameSync(temporary, filename)
    fsyncDirectory(path.dirname(filename))
  }
  finally {
    try {
      fs.unlinkSync(temporary)
    }
    catch {}
  }
}

function fsyncDirectory(directory: string): void {
  const descriptor = fs.openSync(directory, 'r')
  try {
    fs.fsyncSync(descriptor)
  }
  finally {
    fs.closeSync(descriptor)
  }
}

function readJson<T>(filename: string): T | undefined {
  try {
    return JSON.parse(fs.readFileSync(filename, 'utf8')) as T
  }
  catch {
    return undefined
  }
}

function readGeneratedAt(value: unknown): string | undefined {
  if (!value || typeof value !== 'object' || !('generatedAt' in value))
    return undefined
  const generatedAt = value.generatedAt
  return typeof generatedAt === 'string' ? generatedAt : undefined
}
