import type { WebpackCompilationLike, WebpackOptimizerPluginOptions } from './index'
import { BaseOptimizerPlugin, collectWebpack5SourceGraph } from './index'

export class OptimizerPlugin extends BaseOptimizerPlugin {
  constructor(options: WebpackOptimizerPluginOptions = {}) {
    super(options, 5)
  }

  protected collectSourceGraph(compilation: WebpackCompilationLike) {
    return collectWebpack5SourceGraph(compilation)
  }
}

export * from './index'
