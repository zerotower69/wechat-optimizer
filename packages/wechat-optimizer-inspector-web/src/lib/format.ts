export function formatBytes(size: unknown): string {
  if (typeof size !== 'number' || !Number.isFinite(size))
    return '-'
  const units = ['B', 'KB', 'MB', 'GB'] as const
  let value = size
  let unit = 0
  while (Math.abs(value) >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  const digits = unit === 0 ? 0 : 1
  return `${value.toFixed(digits)} ${units[unit]}`
}

export function formatDelta(delta: unknown): string {
  if (typeof delta !== 'number' || !Number.isFinite(delta) || delta === 0)
    return '±0 B'
  return `${delta > 0 ? '+' : '-'}${formatBytes(Math.abs(delta))}`
}

export function formatPercent(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value))
    return '-'
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}%`
}

export function formatTime(ms?: number): string {
  if (!ms)
    return '-'
  const date = new Date(ms)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function shortPath(value: string, max = 72): string {
  if (value.length <= max)
    return value
  return `…${value.slice(value.length - max + 1)}`
}
