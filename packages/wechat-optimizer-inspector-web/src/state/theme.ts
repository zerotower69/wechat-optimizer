import { ref } from 'vue'

export type AppTheme = 'light' | 'dark'

const STORAGE_KEY = 'wechat-inspector.theme'
const theme = ref<AppTheme>('dark')

function isTheme(value: string | null): value is AppTheme {
  return value === 'light' || value === 'dark'
}

function applyTheme(value: AppTheme) {
  theme.value = value
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = value
    document.documentElement.style.colorScheme = value
  }
}

export function initializeTheme() {
  const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null
  const preferred = typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  applyTheme(isTheme(stored) ? stored : preferred)
  return theme.value
}

export function setTheme(value: AppTheme) {
  applyTheme(value)
  if (typeof localStorage !== 'undefined')
    localStorage.setItem(STORAGE_KEY, value)
}

export function toggleTheme() {
  setTheme(theme.value === 'dark' ? 'light' : 'dark')
}

export function useTheme() {
  return { theme, setTheme, toggleTheme }
}
