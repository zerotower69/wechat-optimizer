import type { EditorOpenRequest, SourceAccessOptions, SourceLocation } from './source'
import { spawn as nodeSpawn } from 'node:child_process'
import { createEditorOpenRequest } from './source'

export interface EditorSpawnHandle {
  once: ((event: 'error', listener: (error: Error) => void) => unknown) & ((event: 'spawn', listener: () => void) => unknown)
  unref?: () => void
}

export type EditorSpawn = (command: string, args: readonly string[], options: { stdio: 'ignore' }) => EditorSpawnHandle

export interface OpenInEditorOptions extends SourceAccessOptions, SourceLocation {
  mode?: 'preferred' | 'vscode' | 'system'
  spawn?: EditorSpawn
}

export interface EditorOpenResult {
  opened: true
  mode: 'vscode' | 'system'
  fallback: boolean
  path: string
  line: number
  column: number
}

export class EditorOpenError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EditorOpenError'
  }
}

export async function openInEditor(options: OpenInEditorOptions): Promise<EditorOpenResult> {
  const spawnCommand = options.spawn ?? (nodeSpawn as unknown as EditorSpawn)
  const mode = options.mode ?? 'preferred'
  const requests: EditorOpenRequest[] = []
  if (mode === 'system') {
    requests.push(createEditorOpenRequest({ ...options, mode: 'system' }))
  }
  else if (mode === 'vscode') {
    requests.push(createEditorOpenRequest({ ...options, mode: 'vscode' }))
  }
  else {
    requests.push(createEditorOpenRequest({ ...options, mode: 'vscode' }), createEditorOpenRequest({ ...options, mode: 'system' }))
  }
  let lastError: Error | undefined
  for (const [index, request] of requests.entries()) {
    try {
      await runEditorCommand(request, spawnCommand)
      return { opened: true, mode: request.mode, fallback: mode === 'preferred' && index > 0, path: request.path, line: request.line, column: request.column }
    }
    catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error))
      const retriable = error instanceof Error && (error as NodeJS.ErrnoException).code === 'ENOENT'
      if (index === requests.length - 1 || !retriable)
        break
    }
  }
  throw new EditorOpenError(lastError?.message ?? 'Unable to open the requested source file in an editor.')
}

function runEditorCommand(request: EditorOpenRequest, spawnCommand: EditorSpawn): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawnCommand(request.command, request.args, { stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref?.()
      resolve()
    })
  })
}
