export interface ChartThemeTokens {
  text: string
  muted: string
  panel: string
  grid: string
  tooltip: string
  blue: string
  red: string
  green: string
  yellow: string
}

export const defaultChartTheme: ChartThemeTokens = {
  text: '#dce5ee',
  muted: '#91a2b3',
  panel: '#131b25',
  grid: '#2b3948',
  tooltip: '#0b1118',
  blue: '#5aa7ff',
  red: '#e36476',
  green: '#4bd28a',
  yellow: '#d7a84d',
}

export function readChartTheme(element: HTMLElement): ChartThemeTokens {
  const styles = getComputedStyle(element)
  const value = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback
  return {
    text: value('--text', defaultChartTheme.text),
    muted: value('--text-dim', defaultChartTheme.muted),
    panel: value('--bg-panel', defaultChartTheme.panel),
    grid: value('--border', defaultChartTheme.grid),
    tooltip: value('--bg', defaultChartTheme.tooltip),
    blue: value('--accent', defaultChartTheme.blue),
    red: value('--error', defaultChartTheme.red),
    green: value('--ok', defaultChartTheme.green),
    yellow: value('--warn', defaultChartTheme.yellow),
  }
}
