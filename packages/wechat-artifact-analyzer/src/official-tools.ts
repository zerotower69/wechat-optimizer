import type { WechatOfficialToolStatus } from './types'

async function inspectOptionalPackage(name: WechatOfficialToolStatus['name']): Promise<WechatOfficialToolStatus> {
  try {
    const moduleValue = await import(name)
    const packageValue = moduleValue.default && typeof moduleValue.default === 'object'
      ? moduleValue.default as Record<string, unknown>
      : moduleValue as Record<string, unknown>
    const version = typeof packageValue.version === 'string' ? packageValue.version : undefined
    return { name, available: true, version }
  }
  catch (error) {
    return {
      name,
      available: false,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

export function inspectOfficialTools(): Promise<WechatOfficialToolStatus[]> {
  return Promise.all([
    inspectOptionalPackage('miniprogram-ci'),
    inspectOptionalPackage('miniprogram-automator'),
  ])
}
