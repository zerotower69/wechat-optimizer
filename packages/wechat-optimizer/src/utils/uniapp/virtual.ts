import type { GraphDiagnostic, ParseVirtualModuleResult, VirtualModuleDescriptor } from '@kaitow/wechat-optimizer-core'
import type { OutputChunk } from '../../type'
import path from 'node:path'
import { getUniInputDir, getUniOutputDir } from '../../constants'
import base64url from '../base64url'
import { getUniappOutputPath } from './common'

export const uniPagePrefix = 'uniPage://' as const
export const uniComponentPrefix = 'uniComponent://' as const

function diagnostic(message: string, moduleId: string, evidence?: Record<string, unknown>): GraphDiagnostic {
  return {
    id: `uni-virtual-payload-invalid:${moduleId}`,
    kind: 'uni-virtual-payload-invalid',
    level: 'warning',
    message,
    moduleId,
    evidence,
  }
}

function stripVirtualDecorations(id: string): string {
  return id.replace(/^\0/, '').split('?')[0]
}

function normalizePathValue(value: string): string {
  return value.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+/g, '/')
}

function decodePayload(payload: string): string {
  const decoded = base64url.decode(payload)
  if (!decoded || decoded.includes('\u0000'))
    throw new Error('payload decoded to an invalid string')
  return decoded
}

/** 解析 uni-app 新旧 virtual module 协议，并保留失败原因。 */
export function parseVirtualModule(id: string): ParseVirtualModuleResult {
  const normalizedId = stripVirtualDecorations(id)
  const type = normalizedId.startsWith(uniPagePrefix) ? 'page' : normalizedId.startsWith(uniComponentPrefix) ? 'component' : undefined
  if (!type) {
    return { diagnostics: [] }
  }

  const prefix = type === 'page' ? uniPagePrefix : uniComponentPrefix
  const payload = normalizedId.slice(prefix.length)
  try {
    const decoded = decodePayload(payload)
    let filepath = decoded
    let independentRoot: string | undefined
    let protocol: VirtualModuleDescriptor['protocol'] = 'uniapp-legacy'
    try {
      const parsed: unknown = JSON.parse(decoded)
      if (parsed && typeof parsed === 'object' && typeof (parsed as { filepath?: unknown }).filepath === 'string') {
        filepath = (parsed as { filepath: string }).filepath
        independentRoot = typeof (parsed as { root?: unknown }).root === 'string'
          ? normalizePathValue((parsed as { root: string }).root).replace(/^\/+|\/+$/g, '')
          : undefined
        protocol = 'uniapp-object'
      }
    }
    catch {
      // Legacy payloads are plain paths rather than JSON.
    }

    if (!filepath.trim())
      throw new Error('filepath is empty')
    const descriptor: VirtualModuleDescriptor = {
      type,
      filepath: normalizePathValue(filepath),
      independentRoot,
      protocol,
      normalizedId,
    }
    return { descriptor, diagnostics: [] }
  }
  catch (error) {
    return {
      diagnostics: [diagnostic(`Unable to parse uni-app virtual module: ${error instanceof Error ? error.message : String(error)}`, id)],
    }
  }
}

export function virtualPagePath(filepath: string): `${typeof uniPagePrefix}${string}` {
  return `${uniPagePrefix}${base64url.encode(filepath)}`
}

export function virtualComponentPath(filepath: string): `${typeof uniComponentPrefix}${string}` {
  return `${uniComponentPrefix}${base64url.encode(filepath)}`
}

export function parseVirtualPagePath(uniPageUrl: string) {
  return parseVirtualModule(uniPageUrl).descriptor?.filepath ?? ''
}

export function parseVirtualComponentPath(uniComponentUrl: string) {
  return parseVirtualModule(uniComponentUrl).descriptor?.filepath ?? ''
}

export function isUniVirtualPagePath(path: string): path is `${typeof uniPagePrefix}${string}` {
  return path.startsWith(uniPagePrefix)
}

export function isUniVirtualComponentPath(path: string): path is `${typeof uniComponentPrefix}${string}` {
  return path.startsWith(uniComponentPrefix)
}

export function isUniVirtualPath(path: string): path is `${typeof uniPagePrefix}${string}` | `${typeof uniComponentPrefix}${string}` {
  return isUniVirtualPagePath(path) || isUniVirtualComponentPath(path)
}

// Old: [boolean, string, 'page' | 'component' | null]
type ParseResult
  = | [true, string, 'page' | 'component']
    | [false, string, null]

export function parseVirtualPath<T extends string>(virtualUrl?: T | null): ParseResult {
  const parsed = virtualUrl ? parseVirtualModule(virtualUrl) : undefined
  if (parsed?.descriptor?.type === 'page') {
    return [true, parsed.descriptor.filepath, 'page']
  }
  if (parsed?.descriptor?.type === 'component') {
    return [true, parsed.descriptor.filepath, 'component']
  }
  return [false, virtualUrl ?? '', null]
}

export function checkUniComponentByChunk(chunk?: OutputChunk) {
  if (!chunk || chunk.type !== 'chunk' || !chunk.facadeModuleId) {
    return
  }
  // 如果是虚拟组件这里将会符合虚拟组件的特征
  const facadeModuleId = chunk.facadeModuleId
  let [is, maybePath, type] = parseVirtualPath(facadeModuleId)
  if (!is) {
    return
  }
  if (!path.isAbsolute(maybePath)) {
    maybePath = path.join(getUniInputDir(), maybePath)
  }
  // 获得拟输出路径，无后缀
  const outputPath = getUniappOutputPath(maybePath)

  // 构建产物相对于构建根目录的文件路径名称
  const fileName = chunk.fileName
  const { name, dir, ext } = path.parse(fileName)
  const todo = path.join(getUniOutputDir(), dir, name)
  if (todo !== outputPath) {
    return
  }
  // 进一步判断是否是虚拟组件，虚拟组件
  const moduleIds = chunk.moduleIds
  if (moduleIds.includes(facadeModuleId) && moduleIds.some(item => (item.split('?')[0] === maybePath))) {
    return { type, output: [todo, ext].filter(Boolean).join('.'), input: maybePath }
  }
}
