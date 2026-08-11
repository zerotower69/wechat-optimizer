// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ArtifactPreviewMetrics from './ArtifactPreviewMetrics'

describe('artifactPreviewMetrics', () => {
  it('shows the main package size and exposes subpackage names in an accessible tooltip', () => {
    const wrapper = mount(ArtifactPreviewMetrics, {
      props: {
        preview: {
          size: '6.0 MB',
          mainPackageSize: '1.0 MB',
          fileCount: '1014',
          packages: '2',
          subpackages: [
            { root: 'pages-client', size: '2.0 MB' },
            { root: 'pages-common', size: '3.0 MB' },
          ],
        },
      },
    })

    expect(wrapper.text()).toContain('主包大小')
    expect(wrapper.text()).toContain('1.0 MB')
    const trigger = wrapper.get('button[aria-label="查看分包明细"]')
    expect(trigger.attributes('aria-describedby')).toBe('artifact-subpackages-tooltip')
    const tooltip = wrapper.get('[role="tooltip"]')
    expect(tooltip.text()).toContain('pages-client')
    expect(tooltip.text()).toContain('pages-common')
  })
})
