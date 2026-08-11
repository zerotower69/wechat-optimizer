import { describe, expect, it } from 'vitest'
import { highlightSourceLines, splitHighlightedHtml } from './source-highlight'

describe('sourceHighlight', () => {
  it('highlights registered source languages', async () => {
    const lines = await highlightSourceLines('const answer: number = 42', 'ts')
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('hljs-keyword')
    expect(lines[0]).toContain('hljs-number')
  })

  it('keeps multiline token spans valid on every rendered line', () => {
    expect(splitHighlightedHtml('<span class="hljs-comment">/* one\ntwo */</span>')).toEqual([
      '<span class="hljs-comment">/* one</span>',
      '<span class="hljs-comment">two */</span>',
    ])
  })

  it('escapes unsupported source languages', async () => {
    await expect(highlightSourceLines('<script>alert("x")</script>', 'unknown')).resolves.toEqual([
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;',
    ])
  })
})
