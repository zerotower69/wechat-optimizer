# @kaitow/wechat-optimizer-webpack

Webpack 4/5 bridge for the WeChat mini-program optimizer.

Use the entry point that matches the webpack major version in the host project:

```js
const { OptimizerPlugin } = require('@kaitow/wechat-optimizer-webpack/webpack4')
// const { OptimizerPlugin } = require('@kaitow/wechat-optimizer-webpack/webpack5')

module.exports = {
  plugins: [new OptimizerPlugin({ mode: 'analyze' })],
}
```

The plugin defaults to `analyze` mode and writes `mini-program-optimizer/analysis.json`
relative to `compiler.context`. Configuration values are resolved as:

```text
environment variable > plugin options > defaults
```

Supported environment variables are `WECHAT_OPTIMIZER_MODE`,
`WECHAT_OPTIMIZER_OUTPUT_DIR`, `WECHAT_OPTIMIZER_FAIL_ON_CONFLICT`, and
`WECHAT_OPTIMIZER_EMIT_ARTIFACTS`.
