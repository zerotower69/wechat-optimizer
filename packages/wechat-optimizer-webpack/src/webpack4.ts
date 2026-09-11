import type { WebpackCompilationLike, WebpackOptimizerPluginOptions } from './index'
import { BaseOptimizerPlugin, collectWebpack4SourceGraph } from './index'

export class OptimizerPlugin extends BaseOptimizerPlugin {
  constructor(options: WebpackOptimizerPluginOptions = {}) {
    super(options, 4)
  }

  protected collectSourceGraph(compilation: WebpackCompilationLike) {
    return collectWebpack4SourceGraph(compilation)
  }
}

export * from './index'
