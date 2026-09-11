import type { ServerResponse } from 'node:http'
import { existsSync, promises as fs } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
}

export function resolveDefaultWebDistDir(): string | undefined {
  try {
    const requireModule = createRequire(import.meta.url)
    const manifestPath = requireModule.resolve('@kaitow/wechat-optimizer-inspector-web/package.json')
    const distDir = path.join(path.dirname(manifestPath), 'dist')
    return existsSync(path.join(distDir, 'index.html')) ? distDir : undefined
  }
  catch {
    return undefined
  }
}

export async function serveWebAsset(response: ServerResponse, distDir: string, pathname: string): Promise<boolean> {
  const decoded = safeDecode(pathname)
  if (!decoded || decoded.includes('\0'))
    return false

  const relative = decoded.replace(/^\/+/, '') || 'index.html'
  const resolved = path.resolve(distDir, relative)
  if (resolved !== distDir && !resolved.startsWith(`${distDir}${path.sep}`)) {
    response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
    response.end('Bad Request')
    return true
  }

  if (resolved !== distDir && await isFile(resolved)) {
    return serveFile(response, resolved)
  }

  const looksLikeFile = path.posix.basename(decoded).includes('.')
  if (!looksLikeFile) {
    return serveFile(response, path.join(distDir, 'index.html'))
  }
  return false
}

function safeDecode(pathname: string): string | undefined {
  try {
    return decodeURIComponent(pathname)
  }
  catch {
    return undefined
  }
}

async function isFile(candidate: string): Promise<boolean> {
  try {
    const stats = await fs.stat(candidate)
    return stats.isFile()
  }
  catch {
    return false
  }
}

async function serveFile(response: ServerResponse, filePath: string): Promise<boolean> {
  try {
    const content = await fs.readFile(filePath)
    const type = MIME_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream'
    const cacheable = filePath.includes(`${path.sep}assets${path.sep}`)
    response.writeHead(200, {
      'Content-Type': type,
      'Content-Length': content.byteLength,
      'Cache-Control': cacheable ? 'public, max-age=31536000, immutable' : 'no-store',
    })
    response.end(content)
    return true
  }
  catch {
    return false
  }
}
