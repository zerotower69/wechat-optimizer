import type { Strategy, StrategyContext, StrategyGroup, StrategyOptions } from '../../type'

function normalizeSubpackage(value: string) {
  return value.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
}

function inferredGroupRoots(group: StrategyGroup) {
  const groupId = normalizeSubpackage(group.id)
  return new Set([
    group.subpackage,
    groupId.startsWith('pages-') ? undefined : `pages-${groupId}`,
    groupId,
  ].filter((item): item is string => !!item).map(normalizeSubpackage))
}

function resolveGroupForContext(
  groups: readonly StrategyGroup[],
  context: StrategyContext,
): { group?: StrategyGroup, conflict?: NodeModulesStrategyResultConflict } {
  if (groups.length === 1) {
    return { group: groups[0] }
  }

  const contextualRoots = new Set(context.placement.subpackages.map(normalizeSubpackage))
  const contextualGroups = groups.filter(group => [...inferredGroupRoots(group)].some(root => contextualRoots.has(root)))
  const contextualRootSet = new Set(contextualGroups.flatMap(group => [...inferredGroupRoots(group)]).filter(root => contextualRoots.has(root)))
  if (contextualGroups.length === 1 || contextualRootSet.size === 1) {
    return { group: contextualGroups[0] ?? groups.find(group => [...inferredGroupRoots(group)].some(root => contextualRootSet.has(root))) }
  }

  return {
    conflict: {
      type: 'ambiguous-package-group',
      groups: groups.map(group => group.id),
      message: `package belongs to multiple groups: ${groups.map(group => group.id).join(', ')}`,
    },
  }
}

interface NodeModulesStrategyResultConflict {
  type: string
  packageName?: string
  groups?: readonly string[]
  message: string
}

function resolveGroupRoot(group: StrategyGroup, context: StrategyContext) {
  if (context.resolveSubpackageGroup) {
    return context.resolveSubpackageGroup(group.id, group.subpackage)
  }
  return group.subpackage
    ? normalizeSubpackage(group.subpackage)
    : [...inferredGroupRoots(group)][0]
}

/**
 * 为 node_modules 分组提供声明式策略。
 * 一个 group 可以包含多个 npm 包，它们共享同一个 common/vendor 和迁移计划。
 * 未配置 groups 时保留旧版“包名 -> 分包”的兼容行为。
 */
export function createStrategy(options: StrategyOptions): Strategy {
  const groups = options.groups ?? []
  const groupsByPackage = new Map<string, StrategyGroup[]>()

  for (const group of groups) {
    if (!group.id || !group.dependencies.length) {
      throw new Error('[optimization] strategy group requires id and dependencies')
    }
    for (const packageName of group.dependencies) {
      const packageGroups = groupsByPackage.get(packageName) ?? []
      packageGroups.push(group)
      groupsByPackage.set(packageName, packageGroups)
    }
  }

  return {
    name: options.name,
    resolve(context) {
      const packageName = context.current.nodeModulePackage
      if (!packageName) {
        return undefined
      }

      const configuredGroups = groupsByPackage.get(packageName)
      if (!configuredGroups?.length) {
        return undefined
      }

      const resolvedGroup = resolveGroupForContext(configuredGroups, context)
      if (resolvedGroup.conflict) {
        return {
          chunk: 'common/vendor',
          reason: resolvedGroup.conflict.message,
          conflict: {
            ...resolvedGroup.conflict,
            packageName,
          },
        }
      }

      const group = resolvedGroup.group!
      const subpackage = resolveGroupRoot(group, context)
      if (!subpackage) {
        return undefined
      }

      const normalizedSubpackage = normalizeSubpackage(subpackage)
      return {
        group: group.id,
        chunk: `${normalizedSubpackage}/common/vendor`,
        subpackages: [normalizedSubpackage],
        move: group.move,
        reason: `package-group:${group.id}`,
      }
    },
  }
}

/*
 * The following implementation is intentionally kept out of the public
 * factory. It is used by the automatic strategy and accepts the old broad
 * package matching inputs internally.
 */
export interface AutomaticStrategyOptions {
  name?: string
  packageNames?: readonly string[]
  mainPackages?: readonly string[]
  allowedSubpackages?: readonly string[]
  fallbackSubpackages?: Record<string, string>
  relocationByPackage?: Record<string, StrategyGroup['move']>
}

export function createAutomaticStrategy(options: AutomaticStrategyOptions): Strategy {
  const packageNames = options.packageNames ? new Set(options.packageNames) : undefined
  const mainPackages = new Set(options.mainPackages ?? [])
  const allowedSubpackages = options.allowedSubpackages
    ? new Set(options.allowedSubpackages.map(normalizeSubpackage))
    : undefined
  return {
    name: options.name,
    resolve(context) {
      const packageName = context.current.nodeModulePackage
      if (!packageName) {
        return undefined
      }

      if (mainPackages.has(packageName)) {
        return {
          chunk: 'common/vendor',
          reason: 'explicit-main-package',
        }
      }

      if (packageNames && !packageNames.has(packageName)) {
        return undefined
      }

      const contextualSubpackages = context.placement.subpackages
        .map(normalizeSubpackage)
        .filter(subpackage => !allowedSubpackages || allowedSubpackages.has(subpackage))
      const fallbackSubpackage = options.fallbackSubpackages?.[packageName]
      const subpackages = contextualSubpackages.length > 0
        ? contextualSubpackages
        : fallbackSubpackage
          ? [normalizeSubpackage(fallbackSubpackage)]
          : []

      if (subpackages.length === 0) {
        return undefined
      }

      return {
        chunk: subpackages.length === 1 ? `${subpackages[0]}/common/vendor` : context.defaultChunk,
        subpackages,
        move: options.relocationByPackage?.[packageName],
      }
    },
  }
}
