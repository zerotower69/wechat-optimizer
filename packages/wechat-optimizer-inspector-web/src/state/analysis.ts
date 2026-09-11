import type { BridgeClient } from '@kaitow/wechat-optimizer-inspector/client'
import { reactive } from 'vue'

export type AnalysisStatus = 'running' | 'fresh' | 'stale' | 'failed' | 'unknown'

export interface AnalysisStageView {
  id: 'inspect' | 'baseline-build' | 'baseline-measure' | 'optimized-build' | 'optimized-measure' | 'merge' | 'publish'
  label: string
  state: 'pending' | 'active' | 'complete' | 'failed'
}

export const ANALYSIS_STAGES: readonly AnalysisStageView[] = [
  { id: 'inspect', label: '检查项目', state: 'pending' },
  { id: 'baseline-build', label: '构建基线', state: 'pending' },
  { id: 'baseline-measure', label: '测量基线', state: 'pending' },
  { id: 'optimized-build', label: '构建优化版', state: 'pending' },
  { id: 'optimized-measure', label: '测量优化版', state: 'pending' },
  { id: 'merge', label: '合并 Graph', state: 'pending' },
  { id: 'publish', label: '发布报告', state: 'pending' },
]

export interface AnalysisState {
  status: AnalysisStatus
  originalTarget: string
  inspection?: Record<string, any>
  task?: Record<string, any>
  cache?: Record<string, any>
  report?: Record<string, any>
  logs: readonly Record<string, any>[]
  error?: string
  refreshedAt?: number
}

const STORAGE_KEY = 'wechat-optimizer-inspector:analysis:v1'
let sharedStore: AnalysisStore | undefined

export function normalizeAnalysisStatus(value: any): AnalysisStatus {
  const taskStatus = value?.task?.status
  if (taskStatus === 'queued' || taskStatus === 'running')
    return 'running'
  if (taskStatus === 'failed' || taskStatus === 'cancelled')
    return 'failed'
  if (value?.cache?.status === 'fresh')
    return 'fresh'
  if (value?.cache?.status === 'stale')
    return 'stale'
  return 'unknown'
}

export function getAnalysisRoute(status: AnalysisStatus, target: string): '/inspect' | '/loading' | string {
  if (status === 'running')
    return '/loading'
  if (status === 'fresh' && target !== '/inspect' && target !== '/loading')
    return target || '/'
  return '/inspect'
}

export function hasUnlockedAnalysis(status: AnalysisStatus): boolean {
  return status === 'fresh'
}

export function createAnalysisStore(client?: BridgeClient) {
  const saved = readSavedState()
  const state = reactive<AnalysisState>({
    status: saved?.status ?? 'unknown',
    originalTarget: saved?.originalTarget ?? '/',
    logs: saved?.logs ?? [],
  })

  const save = () => {
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({
        status: state.status,
        originalTarget: state.originalTarget,
        logs: state.logs,
      }))
    }
  }
  const setStatus = (status: AnalysisStatus) => {
    state.status = status
    save()
  }
  const setOriginalTarget = (target: string) => {
    if (target !== '/inspect' && target !== '/loading')
      state.originalTarget = target || '/'
    save()
  }
  const refresh = async (): Promise<AnalysisStatus> => {
    if (!client)
      return state.status
    const [status, logs] = await Promise.all([client.status(), client.logs()])
    state.task = status.task as Record<string, any> | undefined
    state.cache = status.cache as Record<string, any> | undefined
    state.logs = Array.isArray(logs) ? logs : Array.isArray(logs?.logs) ? logs.logs : []
    setStatus(normalizeAnalysisStatus(status))
    state.refreshedAt = Date.now()
    if (state.status === 'fresh') {
      try {
        state.report = await client.report() as Record<string, any>
      }
      catch {
        setStatus('unknown')
      }
    }
    return state.status
  }
  const inspect = async () => {
    if (client)
      state.inspection = await client.inspect()
    return state.inspection
  }
  const run = async () => {
    if (!client || !state.inspection)
      throw new Error('尚未读取项目检查结果。')
    const plan = state.inspection.plan
    const revision = String(state.inspection.revision ?? state.inspection.fingerprint ?? '')
    await client.run(plan, revision)
    setStatus('running')
    return refresh()
  }
  const store = { client, state, setStatus, setOriginalTarget, refresh, inspect, run, retry: run }
  return store
}

export type AnalysisStore = ReturnType<typeof createAnalysisStore>

export function useAnalysis(client?: BridgeClient): AnalysisStore {
  if (!sharedStore || (client && !sharedStore.client))
    sharedStore = createAnalysisStore(client)
  return sharedStore
}

export function resetAnalysisStore(): void {
  sharedStore = undefined
}

function readSavedState(): Pick<AnalysisState, 'status' | 'originalTarget' | 'logs'> | undefined {
  if (typeof window === 'undefined')
    return undefined
  try {
    const value = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? 'null')
    if (!value || typeof value !== 'object')
      return undefined
    return {
      status: ['running', 'fresh', 'stale', 'failed', 'unknown'].includes(value.status) ? value.status : 'unknown',
      originalTarget: typeof value.originalTarget === 'string' ? value.originalTarget : '/',
      logs: Array.isArray(value.logs) ? value.logs : [],
    } as Pick<AnalysisState, 'status' | 'originalTarget' | 'logs'>
  }
  catch { return undefined }
}
