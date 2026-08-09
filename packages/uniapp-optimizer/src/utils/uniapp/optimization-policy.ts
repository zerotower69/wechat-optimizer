import type { ExperimentalOptions, MainCopyPolicy, MainPackageOptions } from '../../type'

function normalizeModulePath(value: string) {
  return value
    .replace(/\\/g, '/')
    .split('?')[0]
    .replace(/^\.\//, '')
    .replace(/^src\//, '')
}

/**
 * Uni 原始 manualChunks 会根据 importer 推断分包归属。
 * 主包源码一旦被分配到分包 common/vendor，主包 chunk 会同步 require 分包文件，
 * 微信小程序运行时不会保证该分包已加载。
 */
export function isSubpackageVendorChunk(chunk: string | undefined, subpackageRoots: Iterable<string>) {
  if (!chunk) {
    return false
  }

  return [...subpackageRoots].some(root => chunk === `${root.replace(/\\/g, '/').replace(/\/$/, '')}/common/vendor`)
}

/** 明确声明必须保留在主包 common/vendor 的模块匹配器。 */
export function createMainSharedMatcher(options: MainPackageOptions) {
  const modules = new Set((options.modules ?? [])
    .map(normalizeModulePath)
    .filter(Boolean))
  const packages = new Set((options.dependencies ?? []).filter(Boolean))

  return Object.freeze({
    matchesModule(normalizedId: string) {
      return modules.has(normalizeModulePath(normalizedId))
    },
    matchesPackage(packageName: string | undefined) {
      return !!packageName && packages.has(packageName)
    },
  })
}

/**
 * 实验性复制只对白名单中的 node_modules 包生效。
 * 命中后保留根目录副本，构建期迁移器仍会复制一份到目标分包。
 */
export function createExperimentalReplicationPolicy(options: ExperimentalOptions) {
  const packages = new Set((options.copyToSubpackages ?? []).filter(Boolean))

  const isEnabledForPackage = (packageName: string) => packages.has(packageName)

  return Object.freeze({
    isEnabledForPackage,
    resolveMainCopy(packageName: string, policy: MainCopyPolicy) {
      return isEnabledForPackage(packageName) ? 'keep' : policy
    },
  })
}
