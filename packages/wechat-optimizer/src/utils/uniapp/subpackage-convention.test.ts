import { describe, expect, it } from 'vitest'
import { checkSubpackageSourceConvention } from './subpackage-convention'

describe('checkSubpackageSourceConvention', () => {
  it('accepts a source module inside the target subpackage directory', () => {
    expect(checkSubpackageSourceConvention('pages-client/hooks/useBindPhoneGuide.ts', 'pages-client')).toBeUndefined()
  })

  it('reports a source module outside the target subpackage directory', () => {
    expect(checkSubpackageSourceConvention('hooks/useBindPhoneGuide.ts', 'pages-client')).toEqual({
      modulePath: 'hooks/useBindPhoneGuide.ts',
      targetRoot: 'pages-client',
      expectedPrefix: 'pages-client/',
      expectedPath: 'src/pages-client/hooks/useBindPhoneGuide.ts',
    })
  })
})
