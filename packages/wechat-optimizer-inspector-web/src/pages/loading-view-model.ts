import type { AnalysisStageView, AnalysisStatus } from '../state/analysis'
import { ANALYSIS_STAGES } from '../state/analysis'

const STATE_TO_NODE: Record<string, AnalysisStageView['id']> = {
  'detect': 'inspect',
  'validate': 'inspect',
  'build:baseline': 'baseline-build',
  'measure:baseline': 'baseline-measure',
  'build:optimized': 'optimized-build',
  'measure:optimized': 'optimized-measure',
  'merge:graph': 'merge',
  'publish': 'publish',
}

export interface LoadingViewModel {
  stages: AnalysisStageView[]
  completedCount: number
  progress: number
  currentLabel: string
  title: string
  description: string
  showOverview: boolean
  showRetry: boolean
}

const FAILURE_LOG_MARKERS = [
  /failed to compile/i,
  /syntax error/i,
  /validationerror/i,
  /error\s+in\s+\.\//i,
]

export function selectAnalysisLogs(logs: readonly Record<string, any>[], failed: boolean): readonly Record<string, any>[] {
  if (!failed)
    return logs.slice(-12)

  const searchStart = Math.max(0, logs.length - 60)
  const failureStart = logs.findIndex((log, index) => {
    if (index < searchStart)
      return false
    const message = String(log?.message ?? '')
    return FAILURE_LOG_MARKERS.some(marker => marker.test(message))
  })

  return failureStart >= 0 ? logs.slice(failureStart, failureStart + 32) : logs.slice(-24)
}

export function createLoadingViewModel(status: AnalysisStatus, task?: Record<string, any>): LoadingViewModel {
  const published = status === 'fresh'
  const failed = status === 'failed' || task?.status === 'failed' || task?.status === 'cancelled'
  const latestState = Array.isArray(task?.states) ? task.states[task.states.length - 1] : undefined
  const currentId = typeof latestState === 'string' ? STATE_TO_NODE[latestState] : undefined
  const currentIndex = Math.max(0, ANALYSIS_STAGES.findIndex(stage => stage.id === currentId))
  const stages = ANALYSIS_STAGES.map((stage, index): AnalysisStageView => ({
    ...stage,
    state: published
      ? 'complete'
      : failed && index === currentIndex
        ? 'failed'
        : index < currentIndex
          ? 'complete'
          : index === currentIndex
            ? 'active'
            : 'pending',
  }))
  const completedCount = published ? stages.length : stages.filter(stage => stage.state === 'complete').length
  const progress = Math.round(completedCount / stages.length * 100)

  return {
    stages,
    completedCount,
    progress,
    currentLabel: published ? '全部阶段完成' : stages[currentIndex]?.label ?? ANALYSIS_STAGES[0].label,
    title: published ? '分析报告已生成' : failed ? '分析未完成' : '正在生成分析报告',
    description: published
      ? '报告已发布，可以进入总览查看正式分析结果。'
      : '每个节点代表一次可验证的流水线阶段，estimated 只表示估算，不替代官方统计。',
    showOverview: status === 'fresh',
    showRetry: failed,
  }
}
