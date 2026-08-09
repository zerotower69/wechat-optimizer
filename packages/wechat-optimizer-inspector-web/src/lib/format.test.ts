import { describe, expect, it } from 'vitest'
import { formatBytes, formatDelta, formatPercent, formatTime, shortPath } from './format'

describe('formatBytes', () => {
  it('rejects non-numeric input', () => {
    expect(formatBytes(undefined)).toBe('-')
    expect(formatBytes('1024')).toBe('-')
    expect(formatBytes(Number.NaN)).toBe('-')
    expect(formatBytes(Number.POSITIVE_INFINITY)).toBe('-')
  })

  it('keeps bytes without decimals', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1023)).toBe('1023 B')
  })

  it('scales to KB/MB/GB with one decimal', () => {
    expect(formatBytes(1024)).toBe('1.0 KB')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(2 * 1024 * 1024)).toBe('2.0 MB')
    expect(formatBytes(3 * 1024 * 1024 * 1024)).toBe('3.0 GB')
  })

  it('handles negative sizes symmetrically', () => {
    expect(formatBytes(-2048)).toBe('-2.0 KB')
  })
})

describe('formatDelta', () => {
  it('renders zero and invalid deltas as neutral', () => {
    expect(formatDelta(0)).toBe('±0 B')
    expect(formatDelta(undefined)).toBe('±0 B')
    expect(formatDelta(Number.NaN)).toBe('±0 B')
  })

  it('prefixes gains with + and losses with -', () => {
    expect(formatDelta(2048)).toBe('+2.0 KB')
    expect(formatDelta(-512)).toBe('-512 B')
  })
})

describe('formatPercent', () => {
  it('rejects non-numeric input', () => {
    expect(formatPercent(undefined)).toBe('-')
    expect(formatPercent('12')).toBe('-')
  })

  it('adds a + sign only for positive values', () => {
    expect(formatPercent(12.34)).toBe('+12.3%')
    expect(formatPercent(-8.76)).toBe('-8.8%')
    expect(formatPercent(0)).toBe('0.0%')
  })
})

describe('formatTime', () => {
  it('returns a dash for missing timestamps', () => {
    expect(formatTime(undefined)).toBe('-')
    expect(formatTime(0)).toBe('-')
  })

  it('formats a timestamp as local HH:MM:SS', () => {
    const ms = new Date(2026, 7, 9, 9, 5, 3).getTime()
    expect(formatTime(ms)).toBe('09:05:03')
  })
})

describe('shortPath', () => {
  it('keeps short paths untouched', () => {
    expect(shortPath('src/pages/index.vue')).toBe('src/pages/index.vue')
  })

  it('truncates long paths from the left with an ellipsis', () => {
    const path = 'src/very/deeply/nested/directory/structure/that/goes/on/forever/index.vue'
    const short = shortPath(path, 32)
    expect(short.length).toBe(32)
    expect(short.startsWith('…')).toBe(true)
    expect(short.endsWith('index.vue')).toBe(true)
  })
})
