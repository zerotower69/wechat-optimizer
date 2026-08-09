import type { WechatOfficialToolStatus } from './types'

export interface OfficialMeasurementOptions {
  appid: string
  projectDir: string
  artifactDir: string
  privateKeyPath: string
  runner?: (options: OfficialMeasurementOptions) => Promise<unknown>
}

export interface OfficialMeasurementPayload {
  totals: { size: number, fileCount: number }
  packages: Array<{ root: string, size: number, fileCount: number }>
}

export function redactDiagnosticMessage(message: string, projectDir?: string): string {
  const redactedSecrets = message.replace(/((?:privatekey|token|password|secret|appid)\s*[=:]\s*)([^\s,;]+)/gi, '$1[REDACTED_SECRET]')
  const pathPattern = projectDir
    ? new RegExp(projectDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')
    : /(?:\/Users\/|\/tmp\/|[A-Za-z]:\\)[^\s,;]+/g
  return redactedSecrets.replace(pathPattern, '[REDACTED_PATH]')
}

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
      error: redactDiagnosticMessage(error instanceof Error ? error.message : String(error)),
    }
  }
}

export function inspectOfficialTools(): Promise<WechatOfficialToolStatus[]> {
  return Promise.all([
    inspectOptionalPackage('miniprogram-ci'),
    inspectOptionalPackage('miniprogram-automator'),
  ])
}

export async function runOfficialMeasurement(options: OfficialMeasurementOptions): Promise<OfficialMeasurementPayload> {
  const raw = options.runner
    ? await options.runner(options)
    : await runMiniprogramCiMeasurement(options)
  const value = typeof raw === 'string' ? JSON.parse(raw) as unknown : raw
  if (!value || typeof value !== 'object')
    throw new Error('Official measurement returned an invalid payload')
  const record = value as Record<string, unknown>
  const totals = record.totals && typeof record.totals === 'object' ? record.totals as Record<string, unknown> : {}
  const packages = Array.isArray(record.packages) ? record.packages : []
  return {
    totals: {
      size: asFiniteNumber(totals.size),
      fileCount: asFiniteNumber(totals.fileCount),
    },
    packages: packages.flatMap((item) => {
      if (!item || typeof item !== 'object')
        return []
      const packageValue = item as Record<string, unknown>
      return typeof packageValue.root === 'string'
        ? [{ root: packageValue.root, size: asFiniteNumber(packageValue.size), fileCount: asFiniteNumber(packageValue.fileCount) }]
        : []
    }),
  }
}

async function runMiniprogramCiMeasurement(options: OfficialMeasurementOptions): Promise<unknown> {
  const moduleValue = await import('miniprogram-ci') as Record<string, unknown>
  const measure = moduleValue.measurePackageSize ?? moduleValue.measure ?? moduleValue.analyze
  if (typeof measure !== 'function')
    throw new Error('miniprogram-ci does not expose a package size measurement API')
  return await (measure as (options: OfficialMeasurementOptions) => Promise<unknown>)(options)
}

function asFiniteNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}
