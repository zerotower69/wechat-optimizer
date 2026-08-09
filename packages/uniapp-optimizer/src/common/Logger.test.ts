import { afterEach, describe, expect, it, vi } from 'vitest'
import { Logger } from './Logger'

describe('Logger', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('writes debug logs through console.debug and onLog', () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {})
    const records: Array<{ level: string, message: string }> = []
    const testLogger = new Logger()
    testLogger.onLog = (_context, level, message) => {
      records.push({ level, message })
    }

    testLogger.debug('[optimization][moved] pages-client/common/vendor <- module.js')

    expect(debug).toHaveBeenCalledOnce()
    expect(debug.mock.calls[0][0]).toContain('[DEBUG] [optimization][moved]')
    expect(records).toEqual([
      { level: 'DEBUG', message: '[optimization][moved] pages-client/common/vendor <- module.js' },
    ])
  })

  it('keeps implicit debug logs out of the console while preserving onLog', () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {})
    const onLog = vi.fn()
    const testLogger = new Logger()
    testLogger.onLog = onLog

    testLogger.debug('hidden from console', true)

    expect(debug).not.toHaveBeenCalled()
    expect(onLog).toHaveBeenCalledOnce()
    expect(onLog.mock.calls[0][1]).toBe('DEBUG')
    expect(onLog.mock.calls[0][2]).toBe('hidden from console')
  })
})
