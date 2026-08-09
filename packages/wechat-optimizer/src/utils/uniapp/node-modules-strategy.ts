import type { MainCopyPolicy, MoveDependencyMode, Strategy, StrategyConflict, StrategyContext, StrategyResolveResult, StrategyResult } from '../../type'

export interface ResolvedNodeModulesStrategy {
  strategyName: string
  result: StrategyResult
}

export interface ResolvedNodeModulesRelocationPlan {
  packageNames: readonly string[]
  subpackages: readonly string[]
  dependencies: MoveDependencyMode
  mainCopy: MainCopyPolicy
}

function normalizeSubpackage(value: string) {
  return value.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
}

function normalizeSubpackages(values: readonly string[] | undefined, knownSubpackages: ReadonlySet<string>) {
  if (!values) {
    return undefined
  }

  const known = new Map([...knownSubpackages].map(value => [normalizeSubpackage(value), value]))
  return values.map((value) => {
    const normalized = normalizeSubpackage(value)
    if (!known.has(normalized)) {
      throw new Error(`[optimization] strategy references unknown subpackage: ${value}`)
    }
    return normalized
  })
}

function normalizeResult(result: Exclude<StrategyResolveResult, string | undefined>, knownSubpackages: ReadonlySet<string>): StrategyResult {
  const subpackages = normalizeSubpackages(result.subpackages, knownSubpackages)
  const moveSubpackages = normalizeSubpackages(result.move?.subpackages, knownSubpackages)
  if (result.chunk !== undefined && (!result.chunk || typeof result.chunk !== 'string')) {
    throw new Error('[optimization] strategy chunk must be a non-empty string')
  }

  return {
    ...result,
    subpackages,
    move: result.move && {
      ...result.move,
      subpackages: moveSubpackages,
    },
  }
}

export function normalizeNodeModulesStrategies(strategy: Strategy | readonly Strategy[] | undefined): readonly Strategy[] {
  if (!strategy) {
    return []
  }
  if (Array.isArray(strategy)) {
    return strategy as readonly Strategy[]
  }
  return [strategy as Strategy]
}

export function resolveNodeModulesStrategy(
  strategies: readonly Strategy[],
  context: StrategyContext,
  knownSubpackages: ReadonlySet<string>,
): ResolvedNodeModulesStrategy | undefined {
  let effective: ResolvedNodeModulesStrategy | undefined
  const conflicts: StrategyConflict[] = []
  for (let index = 0; index < strategies.length; index++) {
    const strategy = strategies[index]
    const output = strategy.resolve(context)
    if (output === undefined) {
      continue
    }
    const result = typeof output === 'string'
      ? { chunk: output }
      : normalizeResult(output, knownSubpackages)
    const resolved = {
      strategyName: strategy.name ?? `strategy-${index + 1}`,
      result,
    }
    if (!effective) {
      effective = resolved
      continue
    }
    conflicts.push({
      strategyName: resolved.strategyName,
      effective: false,
      packageName: context.current.nodeModulePackage,
      message: `strategy ${resolved.strategyName} also matched; ${effective.strategyName} remains effective`,
    })
  }
  if (!effective) {
    return undefined
  }
  return {
    ...effective,
    result: conflicts.length
      ? { ...effective.result, conflicts }
      : effective.result,
  }
}

export function createNodeModulesRelocationPlan(
  result: StrategyResult,
  currentPackageName: string | undefined,
): ResolvedNodeModulesRelocationPlan | undefined {
  const move = result.move
  const subpackages = move?.subpackages ?? result.subpackages
  if (!subpackages?.length) {
    return undefined
  }

  const packageNames = new Set<string>()
  if (move) {
    move.packages?.forEach(packageName => packageNames.add(packageName))
    const includeCurrentPackage = move.includeCurrentPackage ?? !move.packages?.length
    if (includeCurrentPackage && currentPackageName) {
      packageNames.add(currentPackageName)
    }
    move.additionalPackages?.forEach(packageName => packageNames.add(packageName))
  }
  else if (currentPackageName) {
    packageNames.add(currentPackageName)
  }

  if (packageNames.size === 0) {
    return undefined
  }
  return {
    packageNames: [...packageNames],
    subpackages,
    dependencies: move?.dependencies ?? 'direct',
    mainCopy: move?.mainCopy ?? 'removeIfUnused',
  }
}
