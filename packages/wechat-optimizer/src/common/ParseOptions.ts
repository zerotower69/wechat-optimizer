import type { FeatureName, IOptions, LogCategory, LoggerOptions, OptimizerOptions } from '../type'

const featureNames: readonly FeatureName[] = ['packageSplit', 'asyncImport', 'asyncComponent']
const logCategories: readonly LogCategory[] = ['moved', 'common-fallback', 'default', 'uni-skipped']

export class ParseOptions {
  options: IOptions

  constructor(options: IOptions) {
    this.options = options
  }

  get features(): Record<FeatureName, boolean> {
    const configured = this.options.features
    const legacy = this.options.enable
    const legacyFeatures: Partial<Record<FeatureName, boolean>> = {
      packageSplit: legacy?.optimization,
      asyncImport: legacy?.['async-import'],
      asyncComponent: legacy?.['async-component'],
    }
    return Object.fromEntries(
      featureNames.map(name => [name, configured?.[name] ?? legacyFeatures[name] ?? true]),
    ) as Record<FeatureName, boolean>
  }

  get logger(): Record<FeatureName, boolean> {
    const origin = this.options.logger ?? false
    const enabled = typeof origin === 'boolean' ? origin : true
    return Object.fromEntries(featureNames.map(name => [name, enabled])) as Record<FeatureName, boolean>
  }

  get optimizer(): Required<OptimizerOptions> {
    const origin = this.options
    const graph = origin.report?.graph
    const graphEnabled = graph === true
    const graphOptions = typeof graph === 'object' ? graph : undefined
    return {
      features: this.features,
      chunkPriority: origin.chunkPriority ?? 'user',
      mainPackage: {
        modules: origin.mainPackage?.modules ?? [],
        dependencies: origin.mainPackage?.dependencies ?? [],
      },
      dependencies: {
        strategy: origin.dependencies?.strategy,
        exclude: origin.dependencies?.exclude ?? [],
        shared: origin.dependencies?.shared ?? [],
      },
      experimental: {
        copyToSubpackages: origin.experimental?.copyToSubpackages ?? [],
      },
      artifacts: {
        groups: origin.artifacts?.groups ?? [],
      },
      report: {
        graph: {
          source: graphEnabled || graphOptions?.source === true,
          before: graphEnabled || graphOptions?.before === true,
          plan: graphEnabled || graphOptions?.plan === true,
          after: graphEnabled || graphOptions?.after === true,
          artifact: graphEnabled || graphOptions?.artifact === true,
        },
        decisions: origin.report?.decisions ?? false,
        onGraph: origin.report?.onGraph ?? (() => {}),
        onSourceGraph: origin.report?.onSourceGraph ?? (() => {}),
        onGraphStages: origin.report?.onGraphStages ?? (() => {}),
        onArtifactGraph: origin.report?.onArtifactGraph ?? (() => {}),
        onProvenance: origin.report?.onProvenance ?? (() => {}),
        onDecisions: origin.report?.onDecisions ?? (() => {}),
      },
    } as Required<OptimizerOptions>
  }

  get loggerOptions(): Required<LoggerOptions> {
    const origin = this.options.logger
    const options = typeof origin === 'object' && !Array.isArray(origin) ? origin : undefined
    const debug = options?.debug ? [...new Set(options.debug)] : []

    return {
      debug: debug.filter(category => logCategories.includes(category)),
      summary: options?.summary ?? true,
    }
  }
}
