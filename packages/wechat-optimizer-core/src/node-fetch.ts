import type { IncomingMessage } from 'node:http'
import { Buffer } from 'node:buffer'
import http from 'node:http'
import https from 'node:https'

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

/** 使用 Node 14 自带的 http/https 实现 fetch 的最小子集，供 CLI 和本地 Bridge 使用。 */
export function nodeFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const target = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : String(input))
  const transport = target.protocol === 'https:' ? https : target.protocol === 'http:' ? http : undefined
  if (!transport)
    return Promise.reject(new Error(`Unsupported fetch protocol: ${target.protocol}`))

  return new Promise((resolve, reject) => {
    const request = transport.request({
      hostname: target.hostname,
      port: target.port || undefined,
      path: `${target.pathname}${target.search}`,
      method: init.method ?? 'GET',
      headers: toHeaderRecord(init.headers),
    }, (response) => {
      collectResponse(response).then(resolve, reject)
    })

    request.once('error', reject)
    if (init.signal) {
      const abort = () => request.destroy(new Error('The fetch request was aborted.'))
      if (init.signal.aborted) {
        abort()
        return
      }
      init.signal.addEventListener('abort', abort, { once: true })
    }

    const body = toRequestBody(init.body)
    if (body)
      request.write(body)
    request.end()
  })
}

function collectResponse(response: IncomingMessage): Promise<Response> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    response.on('data', chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)))
    response.once('error', reject)
    response.once('end', () => {
      const body = Buffer.concat(chunks).toString('utf8')
      const status = response.statusCode ?? 0
      resolve({
        ok: status >= 200 && status < 300,
        status,
        json: async () => JSON.parse(body) as unknown,
        text: async () => body,
      } as Response)
    })
  })
}

function toHeaderRecord(headers: HeadersInit | undefined): Record<string, string | string[]> {
  if (!headers)
    return {}
  if (Array.isArray(headers))
    return Object.fromEntries(headers.map(([key, value]) => [key, value]))
  if (typeof (headers as Headers).forEach === 'function') {
    const result: Record<string, string> = {}
    ;(headers as Headers).forEach((value, key) => {
      result[key] = value
    })
    return result
  }
  return { ...(headers as Record<string, string>) }
}

function toRequestBody(body: BodyInit | null | undefined): string | undefined {
  if (body == null)
    return undefined
  return typeof body === 'string' ? body : String(body)
}
