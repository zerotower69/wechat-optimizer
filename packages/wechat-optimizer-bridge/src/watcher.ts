import fs from 'node:fs'
import path from 'node:path'
import { optimizerReportCacheDirectory, readProjectManifest } from '@kaitow/wechat-optimizer-core'

export type ProjectWatcherEvent = 'report.updated' | 'config.updated' | 'source.changed'

export interface ProjectWatcherDetail {
  event: ProjectWatcherEvent
  file: string
  at: number
}

export interface ProjectWatcher {
  close: () => void
}

const CONFIG_PATTERN = /^inspector\.config\.(?:mjs|cjs|js|ts|json)$/

export function startProjectWatcher(root: string, onEvent: (detail: ProjectWatcherDetail) => void): ProjectWatcher {
  const watchers = new Map<string, fs.FSWatcher>()
  const debounce = new Map<ProjectWatcherEvent, NodeJS.Timeout>()
  const reportDirectory = path.join(root, optimizerReportCacheDirectory)
  let reportRefreshTimer: NodeJS.Timeout | undefined
  let reportHierarchyPoller: NodeJS.Timeout | undefined
  let closed = false
  const emit = (event: ProjectWatcherEvent, target: string, filename?: string | null) => {
    const pending = debounce.get(event)
    if (pending)
      clearTimeout(pending)
    debounce.set(event, setTimeout(() => {
      debounce.delete(event)
      // macOS 的 fs.watch 可能先通知目录、稍后才让新文件可 stat；在防抖结束时再解析实际文件。
      onEvent({ event, file: toRelative(root, resolveWatchedChange(target, filename)), at: Date.now() })
    }, 50))
  }
  const watchDirectory = (target: string, listener: (filename?: string | null) => void) => {
    try {
      if (!fs.statSync(target).isDirectory() || watchers.has(target))
        return
      const watcher = fs.watch(target, { persistent: true }, (_type, filename) => listener(filename))
      watcher.on('error', () => {
        watcher.close()
        watchers.delete(target)
      })
      watchers.set(target, watcher)
    }
    catch {
      /* unreadable targets are skipped silently */
    }
  }

  function attachReportHierarchy(notify = false) {
    if (closed)
      return
    const segments = optimizerReportCacheDirectory.split(/[\\/]/).filter(Boolean)
    let current = root
    for (const segment of segments) {
      const watchedDirectory = current
      watchDirectory(watchedDirectory, (filename) => {
        const name = filename?.toString()
        if (watchedDirectory === root)
          classifyRootChange(name)
        if (!name || name === segment)
          scheduleReportRefresh(true)
      })
      const next = path.join(current, segment)
      if (!fs.existsSync(next))
        return
      current = next
    }
    watchDirectory(reportDirectory, filename => emit('report.updated', reportDirectory, filename))
    if (notify && fs.existsSync(reportDirectory))
      emit('report.updated', reportDirectory)
  }

  function scheduleReportRefresh(notify: boolean) {
    if (reportRefreshTimer)
      clearTimeout(reportRefreshTimer)
    reportRefreshTimer = setTimeout(() => {
      reportRefreshTimer = undefined
      attachReportHierarchy(notify)
    }, 100)
  }

  function pollReportHierarchy() {
    if (!closed && !watchers.has(reportDirectory) && fs.existsSync(reportDirectory))
      attachReportHierarchy(true)
  }

  function classifyRootChange(filename?: string | null) {
    const name = filename?.toString()
    if (name && (CONFIG_PATTERN.test(name) || /^inspector\.config\..+\.(?:mjs|cjs|js|ts|json)$/.test(name)))
      emit('config.updated', root, name)
    if (name === 'package.json' || name === 'pages.json')
      emit('source.changed', root, name)
  }

  try {
    watchDirectory(root, (filename) => {
      classifyRootChange(filename)
      const firstReportSegment = optimizerReportCacheDirectory.split(/[\\/]/).filter(Boolean)[0]
      if (!filename || filename.toString() === firstReportSegment)
        scheduleReportRefresh(true)
    })
    attachReportHierarchy()
    reportHierarchyPoller = setInterval(pollReportHierarchy, 100)
    const manifest = readProjectManifest(root)
    for (const subpackage of manifest.packages.subpackages) {
      if (!subpackage.packageJson)
        continue
      const packageJson = path.join(root, subpackage.packageJson)
      watchDirectory(path.dirname(packageJson), (filename) => {
        if (filename?.toString() === path.basename(packageJson))
          emit('source.changed', path.dirname(packageJson), filename)
      })
    }
  }
  catch {
    /* an unreadable project root yields no live events */
  }

  return {
    close() {
      for (const timer of debounce.values()) clearTimeout(timer)
      debounce.clear()
      if (reportRefreshTimer)
        clearTimeout(reportRefreshTimer)
      if (reportHierarchyPoller)
        clearInterval(reportHierarchyPoller)
      closed = true
      for (const watcher of watchers.values()) watcher.close()
      watchers.clear()
    },
  }
}

export function resolveWatchedChange(target: string, filename?: string | null): string {
  const joined = filename ? path.join(target, filename) : target
  const stats = safeStat(joined)
  if (!stats && filename === path.basename(target))
    return newestFileIn(target) ?? target
  if (stats?.isDirectory())
    return newestFileIn(joined) ?? joined
  return joined
}

function safeStat(file: string): fs.Stats | undefined {
  try {
    return fs.statSync(file)
  }
  catch {
    return undefined
  }
}

function newestFileIn(directory: string): string | undefined {
  try {
    let newest: string | undefined
    let newestMtime = Number.NEGATIVE_INFINITY
    for (const entry of fs.readdirSync(directory)) {
      const file = path.join(directory, entry)
      const stats = safeStat(file)
      if (stats?.isFile() && stats.mtimeMs > newestMtime) {
        newest = file
        newestMtime = stats.mtimeMs
      }
    }
    return newest
  }
  catch {
    return undefined
  }
}

function toRelative(root: string, filename: string) {
  const relative = path.relative(path.resolve(root), path.resolve(filename))
  return relative === '' ? '.' : relative.split(path.sep).join('/')
}
