import type { PropType } from 'vue'
import { defineComponent, onBeforeUnmount, shallowRef, watch } from 'vue'
import { highlightSourceLines } from '../lib/source-highlight'

interface SourceRange {
  startLine: number
  endLine: number
}

export default defineComponent({
  name: 'SourceCodeBlock',
  props: {
    content: { type: String, required: true },
    language: { type: String, required: true },
    selectedRange: { type: Object as PropType<SourceRange>, default: undefined },
  },
  setup(props) {
    const highlightedLines = shallowRef<string[]>()
    let revision = 0

    watch(() => [props.content, props.language] as const, async () => {
      const currentRevision = ++revision
      highlightedLines.value = undefined
      const lines = await highlightSourceLines(props.content, props.language)
      if (currentRevision === revision)
        highlightedLines.value = lines
    }, { immediate: true })

    onBeforeUnmount(() => {
      revision += 1
    })

    return () => {
      const plainLines = props.content.split('\n')
      const lines = highlightedLines.value ?? plainLines
      return (
        <pre class="source-code hljs">
          {lines.map((line, index) => {
            const lineNumber = index + 1
            const selected = props.selectedRange
            const isSelected = selected && lineNumber >= selected.startLine && lineNumber <= selected.endLine
            return highlightedLines.value
              ? <span class={`line${isSelected ? ' selected' : ''}`} innerHTML={line || ' '} />
              : <span class={`line${isSelected ? ' selected' : ''}`}>{line || ' '}</span>
          })}
        </pre>
      )
    }
  },
})
