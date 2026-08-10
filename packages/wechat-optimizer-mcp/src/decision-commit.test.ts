import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { commitDecisionPreview, createDecisionPreview } from '../../wechat-optimizer-bridge/src/decision-commit'

it('rejects previews unless the formal report is fresh and complete', () => {
  expect(() => createDecisionPreview({
    projectRoot: process.cwd(),
    reportId: 'report-1',
    revision: 'revision-1',
    reportStatus: 'stale',
    measurement: 'official',
    files: { 'inspector.config.ts': 'export default {}' },
    decisions: [],
  })).toThrow(/fresh/i)
})

it('labels static estimates and never claims measured savings', () => {
  const preview = createDecisionPreview({
    projectRoot: process.cwd(),
    reportId: 'report-1',
    revision: 'revision-1',
    reportStatus: 'fresh',
    measurement: 'estimated',
    files: { 'inspector.config.ts': 'export default {}' },
    decisions: [],
  })
  expect(preview.measurement).toBe('estimated')
  expect(preview.budgetConclusion).toMatch(/static|estimate/i)
  expect(preview).not.toHaveProperty('measuredSavings')
})

it('commits only previewed config files and consumes the token once', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-decision-'))
  const preview = createDecisionPreview({
    projectRoot: root,
    reportId: `report-${Date.now()}`,
    revision: `revision-${Date.now()}`,
    reportStatus: 'fresh',
    measurement: 'official',
    files: { 'inspector.config.ts': 'export default {}' },
    decisions: [],
  })
  const calls: string[][] = []
  const runGit = (args: string[]) => {
    calls.push(args)
    return args[0] === 'commit' ? 'commit-1' : ''
  }
  const result = commitDecisionPreview({ projectRoot: root, preview, token: preview.token, reportId: preview.reportId, revision: preview.revision, reportStatus: 'fresh', runGit })
  expect(result.files).toEqual(['inspector.config.ts'])
  expect(calls[0]).toEqual(['add', '--', 'inspector.config.ts'])
  expect(() => commitDecisionPreview({ projectRoot: root, preview, token: preview.token, reportId: preview.reportId, revision: preview.revision, reportStatus: 'fresh', runGit })).toThrow(/already been used/i)
  fs.rmSync(root, { recursive: true, force: true })
})

it('uses the server-registered preview contents instead of a caller-forged preview', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-decision-forged-'))
  const preview = createDecisionPreview({ projectRoot: root, reportId: 'report-forged', revision: 'revision-forged', reportStatus: 'fresh', measurement: 'official', files: { 'inspector.config.ts': 'export default { safe: true }' }, decisions: [] })
  const forged = { ...preview, contents: { 'inspector.config.ts': 'export default { forged: true }' } }
  const runGit = (args: string[]) => args[0] === 'commit' ? 'commit-forged' : ''
  commitDecisionPreview({ projectRoot: root, preview: forged, token: preview.token, reportId: preview.reportId, revision: preview.revision, reportStatus: 'fresh', runGit })
  expect(fs.readFileSync(path.join(root, 'inspector.config.ts'), 'utf8')).toContain('safe: true')
  expect(fs.readFileSync(path.join(root, 'inspector.config.ts'), 'utf8')).not.toContain('forged: true')
  fs.rmSync(root, { recursive: true, force: true })
})
