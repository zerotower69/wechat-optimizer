import { describe, expect, it } from 'vitest'
import { redactDiagnosticMessage, runOfficialMeasurement } from './official-tools'

describe('official measurement tools', () => {
  it('redacts private keys, tokens, and absolute project paths', () => {
    expect(redactDiagnosticMessage('privatekey=/tmp/project/privatekey token=secret /tmp/project')).toBe(
      'privatekey=[REDACTED_SECRET] token=[REDACTED_SECRET] [REDACTED_PATH]',
    )
  })

  it('normalizes official CLI output into a measurement payload', async () => {
    const result = await runOfficialMeasurement({
      appid: 'wx-app',
      projectDir: '/tmp/project',
      artifactDir: '/tmp/project/dist',
      privateKeyPath: '/tmp/project/privatekey',
      runner: async () => JSON.stringify({
        totals: { size: 42, fileCount: 3 },
        packages: [{ root: 'main', size: 42, fileCount: 3 }],
      }),
    })

    expect(result).toEqual({
      totals: { size: 42, fileCount: 3 },
      packages: [{ root: 'main', size: 42, fileCount: 3 }],
    })
  })
})
