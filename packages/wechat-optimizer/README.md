# @kaitow/wechat-optimizer

> [!TIP]
> uni-app 微信小程序分包优化插件。适用于 Vite 驱动的 Vue 3 uni-app 项目。

面向 uni-app 微信小程序的 Vite 分包优化插件。插件利用 Rollup 的模块图和 `manualChunks` 参与分包决策，并在 `closeBundle` 阶段处理构建产物中的 `node-modules` 搬迁、引用重写和报告输出。

> [!CAUTION]
> 构建通过不代表微信小程序运行时一定安全。涉及主包同步引用分包、动态组件或虚拟模块时，必须在微信开发者工具中验证实际页面和控制台。

## 🎏 功能与支持

- **分包优化**：根据 Rollup importer 图计算模块归属，合并到 `manualChunks`。
- **依赖搬迁**：按策略将 `node-modules` 及其静态依赖闭包复制到目标分包，并按需删除主包副本。
- **异步模块调用**：保留 `import()` 跨包处理能力。
- **异步组件引用**：保留 `componentPlaceholder` 处理能力。
- **报告输出**：生成优化前、计划中、最终产物三个阶段的依赖图，以及策略决策报告。

## 安装

```bash
pnpm add -D @kaitow/wechat-optimizer
```

本地测试时，也可以使用工作区的 `link:app` 命令链接构建后的包。

## 🚀 使用

### 1. 修改 `manifest.json`

确保微信小程序开启分包优化：

```json
{
  "mp-weixin": {
    "optimization": {
      "subPackages": true
    }
  }
}
```

### 2. 注册插件

```ts
import uni from '@dcloudio/vite-plugin-uni'
import Optimization, { createStrategy } from '@kaitow/wechat-optimizer'
import { defineConfig } from 'vite'

const featureStrategy = createStrategy({
  name: 'feature',
  groups: [{
    id: 'feature',
    dependencies: ['@scope/feature', '@scope/shared'],
    subpackage: 'pages-feature',
    move: {
      dependencies: 'static',
      mainCopy: 'removeIfUnused',
    },
  }],
})

export default defineConfig({
  plugins: [
    uni(),
    Optimization({
      dependencies: { strategy: featureStrategy },
    }),
  ],
})
```

`Optimization` 是默认插件函数名，`createStrategy` 用于创建 `node_modules` 分组策略。未传入 `enabled` 时默认启用；只有显式传入 `enabled: false` 才会关闭。项目必须在 `inspector.config.*` 中配置受支持的 adapter ID，Core 会自动加载对应实现。旧的 `@uni-ku/*` 包名和旧配置字段不再支持。

### 3. 推荐入口：`inspector.config.ts`

插件入口建议只保留启停开关和配置文件路径，业务选项写在项目根目录的 `inspector.config.ts`：

```ts
import uni from '@dcloudio/vite-plugin-uni'
import Optimization from '@kaitow/wechat-optimizer'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    uni(),
    Optimization({
      enabled: process.env.ZERO_WECHAT_OPTIMIZER !== 'false',
      configFile: 'inspector.config.ts',
    }),
  ],
})
```

```ts
import { createStrategy } from '@kaitow/wechat-optimizer'
// inspector.config.ts
import { defineInspectorConfig } from '@kaitow/wechat-optimizer-core'

const featureStrategy = createStrategy({
  name: 'feature',
  groups: [/* ... */],
})

export default defineInspectorConfig({
  adapter: 'uniapp-vite',
  optimizer: {
    features: { packageSplit: true, asyncImport: true, asyncComponent: true },
    mainPackage: { modules: ['hooks/useBindPhoneGuide.ts'] },
    dependencies: { strategy: featureStrategy },
    chunkPriority: 'optimizer',
  },
})
```

| 入口选项 | 类型 | 默认值 | 作用 |
| --- | --- | --- | --- |
| `enabled` | `boolean` | `true` | 停止开关：显式传入 `false` 时返回空插件列表，不加载配置，不影响业务产物。 |
| `configFile` | `string` | 自动发现 `inspector.config.ts/js/mjs/cjs/mts/cts` | 相对项目根目录的配置文件路径。 |

`inspector.config.ts` 由 `@kaitow/wechat-optimizer-core` 的 `loadInspectorConfig` 加载，项目需要能解析该包（安装或本地链接）。`adapter` 填写内置 ID（例如 `uniapp-vite`），Core 会自动加载对应实现；缺少配置文件或 adapter 时，启用优化器会直接报错。内联传入的运行时选项（如 `report`、`logger`、`logToFile`）会与配置文件合并；内联传入 `features`、`mainPackage`、`dependencies` 等业务选项时会提示迁移到 `inspector.config.ts`。

### 4. 配置说明

#### 配置总览

| 配置项 | 类型 | 默认值 | 作用 | 示例 |
| --- | --- | --- | --- | --- |
| `enabled` | `boolean` | `true` | 插件启停开关，显式传入 `false` 时不参与构建 | [推荐入口](#3-推荐入口inspectorconfigts) |
| `adapter` | `AdapterId` | 无，必须配置 | 声明当前构建平台，由 Core 自动加载对应适配器 | [推荐入口](#3-推荐入口inspectorconfigts) |
| `configFile` | `string` | 自动发现 | `inspector.config.*` 相对路径 | [推荐入口](#3-推荐入口inspectorconfigts) |
| `features` | `object` | 三项均为 `true` | 控制插件功能开关 | [功能开关示例](#功能开关示例) |
| `mainPackage` | `object` | `{ modules: [], dependencies: [] }` | 声明必须留在主包的模块和依赖 | [主包保留示例](#主包保留示例) |
| `dependencies` | `object` | 空策略、空排除、空共享 | 配置 `node_modules` 分包策略 | [依赖策略示例](#依赖策略示例) |
| `experimental` | `object` | `{ copyToSubpackages: [] }` | 显式开启主包保留并复制到分包 | [实验性复制示例](#实验性复制示例) |
| `chunkPriority` | `'optimizer' \\| 'user'` | `'user'` | 决定插件策略和已有 `manualChunks` 的优先级 | [优先级示例](#优先级示例) |
| `report` | `object` | 全部关闭 | 输出依赖图和策略决策报告 | [报告示例](#报告示例) |
| `logger` | `boolean \\| object` | `false` | 控制构建日志 | [日志示例](#日志示例) |
| `logToFile` | `boolean \\| string` | 关闭 | 将日志追加写入文件 | [日志落盘示例](#日志落盘示例) |

#### 功能开关示例

```ts
Optimization({
  features: {
    packageSplit: true,
    asyncImport: true,
    asyncComponent: true,
  },
  mainPackage: {
    modules: ['hooks/useBindPhoneGuide.ts'],
    dependencies: ['@scope/shared-runtime'],
  },
  dependencies: {
    strategy: [featureStrategy],
    exclude: ['@scope/always-main'],
    shared: ['@scope/shared-runtime'],
  },
  experimental: {
    copyToSubpackages: [],
  },
  chunkPriority: 'optimizer',
  report: {
    graph: { before: true, plan: true, after: true },
    decisions: true,
  },
  logger: {
    debug: [],
    summary: true,
  },
})
```

| 配置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `features.packageSplit` | `boolean` | `true` | 开启主分包优化、策略匹配、产物搬迁和分包登记。 |
| `features.asyncImport` | `boolean` | `true` | 处理跨分包的异步 `import()`。 |
| `features.asyncComponent` | `boolean` | `true` | 处理异步组件占位和组件引用。 |

#### 主包保留示例

```ts
Optimization({
  mainPackage: {
    modules: ['hooks/useBindPhoneGuide.ts'],
    dependencies: ['@scope/shared-runtime'],
  },
})
```

| 配置项 | 类型 | 说明 |
| --- | --- | --- |
| `mainPackage.modules` | `string[]` | 相对于 `src/` 的源码路径；这些模块不会被策略迁移到分包。 |
| `mainPackage.dependencies` | `string[]` | npm 包名；这些包优先保留在主包 `common/vendor`。 |

#### 依赖策略示例

```ts
const featureStrategy = createStrategy({
  name: 'feature',
  groups: [{
    id: 'feature',
    dependencies: ['@scope/feature', '@scope/shared'],
    subpackage: 'pages-feature',
    move: {
      dependencies: 'static',
      mainCopy: 'removeIfUnused',
    },
  }],
})

Optimization({
  dependencies: {
    strategy: [featureStrategy],
    exclude: ['@scope/always-main'],
    shared: ['@scope/shared-runtime'],
  },
})
```

| 配置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `dependencies.strategy` | `Strategy \\| Strategy[]` | 未配置 | 一个策略或多个有优先级的策略；首个命中结果生效。 |
| `dependencies.exclude` | `string[]` | `[]` | 禁止自动迁移的 npm 包，适合状态、请求客户端等主包单例依赖。 |
| `dependencies.shared` | `string[]` | `[]` | 多个分包都会使用的依赖，优先按公共依赖处理。 |

#### 策略字段示例

| 配置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `name` | `string` | `strategy-N` | 策略名称，用于日志和 `strategy-decisions.json`。 |
| `groups` | `StrategyGroup[]` | `[]` | 将多个 npm 包组织成逻辑分组。 |
| `groups[].id` | `string` | 必填 | 分组标识，也用于自动推导分包名。 |
| `groups[].dependencies` | `string[]` | 必填 | 归属于该分组的 npm 包名。多个包可以共享一个分包。 |
| `groups[].subpackage` | `string` | 自动推导 | 显式指定目标分包根；省略时根据 `id` 复用或自动创建。 |
| `groups[].move` | `object` | 默认直接迁移 | 配置依赖闭包和主包副本策略。 |

#### 搬迁策略示例

```ts
createStrategy({
  groups: [{
    id: 'decoration',
    dependencies: ['@scope/decoration'],
    subpackage: 'pages-decoration',
    move: {
      packages: ['@scope/decoration'],
      includeCurrentPackage: true,
      additionalPackages: ['@scope/decoration-common'],
      subpackages: ['pages-decoration'],
      dependencies: 'static',
      mainCopy: 'removeIfUnused',
    },
  }],
})
```

| 配置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `move.packages` | `string[]` | 当前包 | 指定完整搬迁包集合。 |
| `move.includeCurrentPackage` | `boolean` | 根据 `packages` 推导 | 是否把当前模块所属 npm 包加入搬迁集合。 |
| `move.additionalPackages` | `string[]` | `[]` | 在当前集合上追加 npm 包。 |
| `move.subpackages` | `string[]` | 策略目标分包 | 覆盖策略结果的目标分包。 |
| `move.dependencies` | `'direct' \\| 'static'` | `'direct'` | `static` 会连带搬迁构建产物中可解析的静态依赖闭包。 |
| `move.mainCopy` | `'keep' \\| 'removeIfUnused'` | `'removeIfUnused'` | 控制主包副本是否保留。 |

#### 实验性复制示例

```ts
Optimization({
  experimental: {
    copyToSubpackages: ['@scope/stateless-runtime'],
  },
})
```

| 配置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `experimental.copyToSubpackages` | `string[]` | `[]` | 显式保留主包副本，并将命中的依赖复制到目标分包。可能增加总体积。 |

#### 优先级示例

```ts
Optimization({
  chunkPriority: 'optimizer',
})
```

| 值 | 说明 |
| --- | --- |
| `'optimizer'` | 优先采用插件对分包专属模块的判断，再回退到用户 `manualChunks`。 |
| `'user'` | 优先采用已有用户 `manualChunks` 结果，插件只处理未被用户规则接管的模块。 |

#### 报告示例

```ts
Optimization({
  report: {
    graph: { before: true, plan: true, after: true },
    decisions: true,
    onGraph: snapshot => console.log(snapshot),
    onGraphStages: stages => console.log(stages),
    onDecisions: decisions => console.log(decisions),
  },
})
```

| 配置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `report.graph.before` | `boolean` | `false` | 输出构建前静态依赖图。 |
| `report.graph.plan` | `boolean` | `false` | 输出策略计算和模块归属后的计划图。 |
| `report.graph.after` | `boolean` | `false` | 输出产物搬迁后的最终依赖图。 |
| `report.decisions` | `boolean` | `false` | 输出策略命中、冲突和回退记录。 |
| `report.onGraph` | `(snapshot) => void` | 无 | 接收计划阶段图，供自定义分析使用。 |
| `report.onGraphStages` | `(stages) => void` | 无 | 一次接收三个阶段的图快照。 |
| `report.onDecisions` | `(decisions) => void` | 无 | 接收策略决策列表。 |

报告固定写入 `node_modules/.cache/zero-wechat-optimizer/`，文件名如下：

| 文件名 | 内容 |
| --- | --- |
| `dependency-graph.before.json` | 优化前静态依赖图。 |
| `dependency-graph.plan.json` | 策略计算后的计划图。 |
| `dependency-graph.after.json` | 最终构建产物依赖图。 |
| `strategy-decisions.json` | 策略命中和冲突记录。 |

该说明直接包含在 npm 包 README 中，不依赖工作区根目录的其他文件。

#### 日志示例

```ts
Optimization({
  logger: {
    debug: ['moved', 'common-fallback'],
    summary: true,
  },
})
```

| 配置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `logger: true` | `boolean` | `false` | 开启插件状态日志和分类计数。 |
| `logger: false` | `boolean` | `false` | 关闭普通日志；构建状态和分包汇总仍按插件状态输出。 |
| `logger.debug` | `LogCategory[]` | `[]` | 通过 `console.debug` 输出分类明细，只允许 `moved`、`common-fallback`、`default`、`uni-skipped`。 |
| `logger.summary` | `boolean` | `true` | 是否输出四类日志计数汇总。 |

#### 日志落盘示例

```ts
Optimization({
  logToFile: true,
})
```

| 配置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `logToFile: true` | `boolean` | 关闭 | 写入固定缓存目录下的 `logs.log`。 |
| `logToFile: 'path'` | `string` | 无 | 写入指定路径。 |

`logger` 保持兼容 `true` / `false`。对象形式只使用 `debug` 和 `summary`。四个 `debug` 分类为 `moved`、`common-fallback`、`default`、`uni-skipped`，默认不打印明细但默认输出计数。

以下示例使用内联传参（兼容回退方式）；新接入建议把业务选项放入 `inspector.config.ts`。

### 5. `node_modules` 分包策略

同一 `groups` 可以把多个 npm 包放入一个分包。省略 `subpackage` 时，插件会根据 `id` 推导或自动登记分包根。

多个策略按数组顺序检查：

1. 第一个返回结果的策略生效。
2. 后续策略仍会检查是否命中。
3. 后续命中不会覆盖首个结果，并记录策略冲突诊断。

迁移选项：

- `move.dependencies: 'direct'`：只搬迁声明的依赖。
- `move.dependencies: 'static'`：连带搬迁构建产物中可解析的静态依赖闭包。
- `move.mainCopy: 'keep'`：保留主包副本。
- `move.mainCopy: 'removeIfUnused'`：确认主包不再引用后删除副本。

`experimental.copyToSubpackages` 是显式 opt-in 能力，用于“主包保留一份，同时复制到分包”。它可能增加总体积，只应配置无状态或确实需要复制的依赖。

### 6. 构建执行阶段

- 配置阶段：读取 uni-app 配置，初始化路径解析器。
- Rollup 分析阶段：建立 importer 图，计算模块归属并合并 `manualChunks`。
- `generateBundle`：保存优化计划和当前模块放置信息。
- `closeBundle`：搬迁产物、重写引用、更新分包登记，生成最终依赖图。

插件不负责微信 DevTools 的运行时校验。构建成功后，应使用微信开发者工具检查实际页面和控制台。

## ⚠️ 重要限制

- 不能保证所有主包与分包的运行时引用都能被静态分析安全消除。
- 需要长期保留在主包的业务模块必须通过 `mainPackage` 显式声明。
- `closeBundle` 完成只表示文件处理成功，不等同于微信运行时验证成功。
- 虚拟模块不参与自动迁移决策；遇到无法安全归属的模块会回退到公共依赖区域。

## ✅ 推荐验证流程

```bash
# 关闭优化，生成 before 包体快照
npm run build:mp-weixin:before

# 开启优化，生成依赖图和 after 包体快照
npm run build:mp-weixin

# 查看依赖图和包体积对比
npm run inspect:optimizer -- --port 4174
```

报告目录固定为 `node_modules/.cache/zero-wechat-optimizer`。不要对同一份构建产物连续生成 `before` 和 `after`，必须分别对应关闭与开启优化的两次构建。

## 🙏 致谢

本插件的分包优化基础能力和早期设计思路来源于 [uni-ku/bundle-optimizer](https://github.com/uni-ku/bundle-optimizer)，感谢 `uni-ku` 团队及原作者的开源工作。

相关历史实现和提交过程可参考 [Vanisper/uniapp-bundle-optimizer](https://github.com/Vanisper/uniapp-bundle-optimizer)。当前 `@kaitow/wechat-optimizer` 是独立维护和发布的版本，新增了策略化 `node_modules` 搬迁、静态依赖图、固定报告协议、微信产物分析协作以及 MCP / Inspector 配套能力。

许可证和版权信息请以本包随附的 `LICENSE` 文件及上游仓库许可说明为准。
