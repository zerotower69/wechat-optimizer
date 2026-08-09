export interface SubpackageSourceConventionViolation {
  readonly modulePath: string
  readonly targetRoot: string
  readonly expectedPrefix: string
  readonly expectedPath: string
}

function normalizePath(value: string) {
  return value.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
}

/**
 * 校验被自动归属到分包的源码模块是否位于对应的源码分包目录。
 * 例如 pages-client 分包的源码应位于 src/pages-client/ 下。
 */
export function checkSubpackageSourceConvention(
  modulePath: string,
  targetRoot: string,
): SubpackageSourceConventionViolation | undefined {
  const normalizedModulePath = normalizePath(modulePath)
  const normalizedRoot = normalizePath(targetRoot)
  if (!normalizedModulePath || !normalizedRoot || normalizedModulePath.startsWith(`${normalizedRoot}/`)) {
    return undefined
  }

  const expectedPrefix = `${normalizedRoot}/`
  return {
    modulePath: normalizedModulePath,
    targetRoot: normalizedRoot,
    expectedPrefix,
    expectedPath: `src/${expectedPrefix}${normalizedModulePath}`,
  }
}
