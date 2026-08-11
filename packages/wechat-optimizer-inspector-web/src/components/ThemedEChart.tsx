import type { PropType } from 'vue'
import type { ChartThemeTokens } from '../lib/chart-theme'
import type { ECharts, EChartsCoreOption } from '../lib/echarts-runtime'
import { CircleAlert, Download, LoaderCircle } from '@lucide/vue'
import { defineComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { readChartTheme } from '../lib/chart-theme'

export type EChartOptionFactory = (theme: ChartThemeTokens) => EChartsCoreOption

export default defineComponent({
  name: 'ThemedEChart',
  props: {
    optionFactory: { type: Function as PropType<EChartOptionFactory>, required: true },
    filename: { type: String, required: true },
    ariaLabel: { type: String, required: true },
  },
  setup(props) {
    const containerRef = ref<HTMLElement>()
    const ready = ref(false)
    const loadError = ref(false)
    let chart: ECharts | undefined
    let resizeObserver: ResizeObserver | undefined
    let themeObserver: MutationObserver | undefined
    let themeFrame = 0
    let disposed = false
    let createChart: typeof import('../lib/echarts-runtime')['createEChart'] | undefined

    const renderOption = () => {
      const container = containerRef.value
      if (!chart || !container)
        return
      chart.setOption(props.optionFactory(readChartTheme(container)), { notMerge: true, lazyUpdate: true })
    }
    const renderTheme = () => {
      cancelAnimationFrame(themeFrame)
      themeFrame = requestAnimationFrame(() => {
        renderOption()
        chart?.resize()
      })
    }
    const download = (dataUrl: string, extension: 'png' | 'svg') => {
      const filename = props.filename.replace(/\.[^.]+$/, '')
      const anchor = document.createElement('a')
      anchor.href = dataUrl
      anchor.download = `${filename}.${extension}`
      anchor.click()
    }
    const exportPng = () => {
      const container = containerRef.value
      if (!chart || !container)
        return
      const dataUrl = chart.getDataURL({
        type: 'png',
        pixelRatio: 2,
        backgroundColor: readChartTheme(container).panel,
      })
      download(dataUrl, 'png')
    }
    const exportSvg = () => {
      const container = containerRef.value
      if (!container || !createChart)
        return
      const exportContainer = document.createElement('div')
      exportContainer.style.cssText = `position:fixed;left:-10000px;top:0;width:${Math.max(container.clientWidth, 640)}px;height:${Math.max(container.clientHeight, 320)}px;`
      document.body.appendChild(exportContainer)
      const exportChart = createChart(exportContainer, 'svg')
      try {
        exportChart.setOption(props.optionFactory(readChartTheme(container)), { notMerge: true, lazyUpdate: false })
        download(exportChart.getDataURL({ type: 'svg', backgroundColor: readChartTheme(container).panel }), 'svg')
      }
      finally {
        exportChart.dispose()
        exportContainer.remove()
      }
    }

    onMounted(async () => {
      if (!containerRef.value)
        return
      try {
        const { createEChart } = await import('../lib/echarts-runtime')
        if (disposed || !containerRef.value)
          return
        createChart = createEChart
        chart = createChart(containerRef.value)
        renderOption()
        ready.value = true
        if (typeof ResizeObserver !== 'undefined') {
          resizeObserver = new ResizeObserver(() => chart?.resize())
          resizeObserver.observe(containerRef.value)
        }
        if (typeof MutationObserver !== 'undefined') {
          themeObserver = new MutationObserver(renderTheme)
          themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
        }
      }
      catch {
        loadError.value = true
      }
    })

    watch(() => props.optionFactory, renderOption)

    onBeforeUnmount(() => {
      disposed = true
      cancelAnimationFrame(themeFrame)
      resizeObserver?.disconnect()
      themeObserver?.disconnect()
      chart?.dispose()
      chart = undefined
    })

    return () => (
      <div class="echart-shell">
        <div class="echart-canvas" ref={containerRef} role="img" aria-label={props.ariaLabel} />
        {!ready.value && !loadError.value && (
          <span class="chart-loading">
            <span class="chart-loading-content">
              <LoaderCircle size={13} aria-hidden="true" />
              图表加载中…
            </span>
          </span>
        )}
        {loadError.value && (
          <span class="chart-loading error">
            <span class="chart-loading-content">
              <CircleAlert size={13} aria-hidden="true" />
              图表加载失败
            </span>
          </span>
        )}
        <span class="chart-export-actions" aria-label="导出图表">
          <button class="chart-export-button" type="button" disabled={!ready.value} onClick={exportPng} title="导出当前图表为 PNG">
            <Download size={12} aria-hidden="true" />
            <span>PNG</span>
          </button>
          <button class="chart-export-button" type="button" disabled={!ready.value} onClick={exportSvg} title="导出当前图表为 SVG">
            <Download size={12} aria-hidden="true" />
            <span>SVG</span>
          </button>
        </span>
      </div>
    )
  },
})
