import type { BridgeConnectionError } from './bridge-client'
import type { RouteConnectionError } from './router'

export function toRouteError(error: unknown): RouteConnectionError {
  if (isBridgeConnectionError(error)) {
    if (error.code === 'unauthorized')
      return { kind: 'unauthorized', message: error.message, status: error.status }
    if (error.code === 'bridge-error')
      return { kind: 'bridge-error', message: error.message, status: error.status }
    if (isRefusedCause(error.cause))
      return { kind: 'connection-refused', message: 'The Bridge refused the connection.' }
    return { kind: networkKind(error), message: error.message, status: error.status }
  }
  const cause = error instanceof Error ? (error as Error & { cause?: unknown }).cause : undefined
  if (isRefusedCause(cause)) {
    return { kind: 'connection-refused', message: 'The Bridge refused the connection.' }
  }
  return { kind: 'network', message: error instanceof Error ? shortMessage(error.message) : 'Bridge is unreachable.' }
}

export function formatErrorDiagnostic(error: RouteConnectionError, bridgeUrl: string): string {
  const lines = [
    'wechat-inspector connection diagnostic',
    `bridge: ${sanitizeUrl(bridgeUrl)}`,
    `kind: ${error.kind}`,
  ]
  if (error.status !== undefined)
    lines.push(`status: ${error.status}`)
  lines.push(`message: ${shortMessage(error.message)}`)
  return lines.join('\n')
}

function networkKind(error: BridgeConnectionError): RouteConnectionError['kind'] {
  return /refused|ECONNREFUSED/i.test(error.message) ? 'connection-refused' : 'network'
}

function isRefusedCause(cause: unknown): boolean {
  if (!cause || typeof cause !== 'object')
    return false
  const code = (cause as { code?: unknown }).code
  return code === 'ECONNREFUSED'
}

function isBridgeConnectionError(error: unknown): error is BridgeConnectionError {
  return !!error && typeof error === 'object' && 'code' in error && 'message' in error
}

function sanitizeUrl(value: string): string {
  try {
    const url = new URL(value)
    return url.origin
  }
  catch {
    return 'unknown'
  }
}

function shortMessage(message: string): string {
  const clean = message.replace(/bearer\s+[\w\-.]+/gi, 'bearer [REDACTED]').replace(/\/[^\s:'"]*\.[a-z]{1,5}/gi, match => match.startsWith('/') ? match.split('/').pop() ?? match : match)
  return clean.length > 200 ? `${clean.slice(0, 200)}…` : clean
}
