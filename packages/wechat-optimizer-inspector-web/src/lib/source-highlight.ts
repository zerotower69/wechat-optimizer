type Highlighter = (typeof import('highlight.js/lib/core'))['default']
type SupportedLanguage = keyof typeof LANGUAGE_LOADERS

const LANGUAGE_LOADERS = {
  bash: () => import('highlight.js/lib/languages/bash'),
  css: () => import('highlight.js/lib/languages/css'),
  javascript: () => import('highlight.js/lib/languages/javascript'),
  json: () => import('highlight.js/lib/languages/json'),
  markdown: () => import('highlight.js/lib/languages/markdown'),
  typescript: () => import('highlight.js/lib/languages/typescript'),
  xml: () => import('highlight.js/lib/languages/xml'),
  yaml: () => import('highlight.js/lib/languages/yaml'),
} as const

const LANGUAGE_ALIASES: Record<string, SupportedLanguage> = {
  cjs: 'javascript',
  css: 'css',
  html: 'xml',
  js: 'javascript',
  json: 'json',
  jsx: 'javascript',
  less: 'css',
  md: 'markdown',
  mjs: 'javascript',
  scss: 'css',
  sh: 'bash',
  ts: 'typescript',
  tsx: 'typescript',
  vue: 'xml',
  wxml: 'xml',
  wxss: 'css',
  xml: 'xml',
  yaml: 'yaml',
  yml: 'yaml',
}

let highlighterPromise: Promise<Highlighter> | undefined
const languagePromises = new Map<SupportedLanguage, Promise<void>>()

export async function highlightSourceLines(content: string, language: string): Promise<string[]> {
  const resolvedLanguage = LANGUAGE_ALIASES[language.toLowerCase().replace(/^\./, '')]
  if (!resolvedLanguage)
    return content.split('\n').map(escapeHtml)

  try {
    const highlighter = await loadHighlighter(resolvedLanguage)
    const highlighted = highlighter.highlight(content, { language: resolvedLanguage, ignoreIllegals: true }).value
    return splitHighlightedHtml(highlighted)
  }
  catch {
    return content.split('\n').map(escapeHtml)
  }
}

export function splitHighlightedHtml(highlighted: string): string[] {
  const lines: string[] = []
  const openSpans: string[] = []
  const tokens = highlighted.split(/(<span\b[^>]*>|<\/span>|\n)/g)
  let current = ''

  for (const token of tokens) {
    if (!token)
      continue
    if (token === '\n') {
      lines.push(`${current}${'</span>'.repeat(openSpans.length)}`)
      current = openSpans.join('')
    }
    else if (token.startsWith('<span')) {
      openSpans.push(token)
      current += token
    }
    else if (token === '</span>') {
      openSpans.pop()
      current += token
    }
    else {
      current += token
    }
  }

  lines.push(`${current}${'</span>'.repeat(openSpans.length)}`)
  return lines
}

async function loadHighlighter(language: SupportedLanguage): Promise<Highlighter> {
  highlighterPromise ??= import('highlight.js/lib/core').then(module => module.default)
  const highlighter = await highlighterPromise
  let languagePromise = languagePromises.get(language)
  if (!languagePromise) {
    languagePromise = LANGUAGE_LOADERS[language]().then((module) => {
      highlighter.registerLanguage(language, module.default)
    })
    languagePromises.set(language, languagePromise)
  }
  await languagePromise
  return highlighter
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\'', '&#039;')
}
