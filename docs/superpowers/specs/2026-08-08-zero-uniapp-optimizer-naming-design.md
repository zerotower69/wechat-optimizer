# `@zero` uni-app 优化工具命名重构规格

## 1. 目标

将现有 `@uni-ku/*` workspace 重构为 `@zero/*`，并将公开配置从内部实现导向的命名改为面向使用意图的命名。

本次为破坏性升级：不保留旧包名、旧 CLI、旧环境变量、旧缓存路径、旧报告文件名或旧配置字段兼容层。

命名原则：

- 公开 API 使用完整领域词，例如 `mainPackage`、`dependencies`，不使用不明确的缩写。
- 父级已经提供语境时，子字段避免重复，例如 `dependencies.strategy`，而非 `dependencies.dependencyPlacementStrategy`。
- JavaScript/TypeScript 配置字段使用 camelCase。
- 公开配置不暴露 `node_modules`、`manualChunks`、`raw/core/final` 等内部实现术语。

## 2. 包、目录与 CLI

### 2.1 发布包

| 当前包名 | 新包名 | CLI |
| --- | --- | --- |
| `@uni-ku/bundle-optimizer` | `@zero/wechat-optimizer` | 无 |
| `@uni-ku/bundle-optimizer-inspector` | `@zero/wechat-optimizer-inspector` | `wechat-inspector-legacy` |
| `@uni-ku/uniapp-wechat-analyzer` | `@zero/wechat-artifact-analyzer` | `zero-wechat-analyze` |

所有新发布包从 `1.0.0` 开始。不得发布 `@uni-ku/*` 的兼容、别名或转发包。

### 2.2 Workspace

```text
packages/uniapp-opmization
→ packages/wechat-optimizer

packages/bundle-optimizer
→ packages/wechat-optimizer

packages/bundle-optimizer-inspector
→ packages/wechat-optimizer-inspector

packages/uniapp-wechat-analyzer
→ packages/wechat-artifact-analyzer
```

私有根包改为 `@zero/wechat-optimizer-workspace`，并继续设置 `private: true`。

### 2.3 CLI

```bash
wechat-inspector-legacy run
zero-wechat-analyze analyze --artifact-dir dist/build/mp-weixin --snapshot after
```

旧的 `bundle-optimizer-inspector` 与 `uniapp-wechat-analyzer` bin 不再保留。

## 3. 优化插件公开 API

### 3.1 入口

默认导出继续命名为 `Optimization`：

```ts
import Optimization, { createStrategy } from '@zero/wechat-optimizer'
```

包名已经限定 uni-app 语境，因此不将入口改为更长的 `uniappOptimizer`。

### 3.2 顶层配置

```ts
Optimization({
  features: {
    packageSplit: true,
    asyncImport: true,
    asyncComponent: true,
  },

  mainPackage: {
    modules: ['hooks/useBindPhoneGuide.ts'],
    dependencies: ['@xiaoe/mp_course_fe'],
  },

  dependencies: {
    strategy: decorationStrategy,
    exclude: [],
    shared: [],
  },

  experimental: {
    copyToSubpackages: [],
  },

  report: {
    graph: {
      before: true,
      plan: true,
      after: true,
    },
    decisions: true,
  },

  chunkPriority: 'optimizer',

  logger: {
    debug: [],
    summary: true,
  },
})
```

### 3.3 旧字段迁移

| 当前字段 | 新字段 | 语义 |
| --- | --- | --- |
| `enable.optimization` | `features.packageSplit` | 是否执行分包归属优化 |
| `enable['async-import']` | `features.asyncImport` | 是否处理异步导入 |
| `enable['async-component']` | `features.asyncComponent` | 是否处理异步组件 |
| `optimization.mainShared.modules` | `mainPackage.modules` | 保留在主包的源码模块 |
| `optimization.mainShared.packages` | `mainPackage.dependencies` | 保留在主包的 npm 依赖 |
| `optimization.nodeModules.strategy` | `dependencies.strategy` | 依赖归属策略 |
| `experimental.replicate.enabled/packages` | `experimental.copyToSubpackages` | 显式复制到分包的依赖列表；空数组表示关闭 |
| `reports.graphStages` | `report.graph` | 三份依赖图快照开关 |
| `reports.decisions` | `report.decisions` | 策略决策报告开关 |
| `manualChunksPriority` | `chunkPriority` | 分包规则优先级 |
| `logger.verbose` | `logger.debug` | 详细调试日志分类 |
| `logger.count` | `logger.summary` | 计数汇总日志开关 |

`logger: true | false` 继续作为简写配置保留。`true` 使用默认日志行为，`false` 关闭普通日志。

### 3.4 依赖归属配置

`dependencies` 是 npm 依赖的分包规则入口：

```ts
dependencies: {
  strategy: decorationStrategy,
  exclude: ['@scope/keep-in-main'],
  shared: ['@scope/shared-runtime'],
}
```

- `strategy`：单个策略或按优先级排列的策略数组。
- `exclude`：禁止自动迁移、始终保留在主包的 npm 依赖。
- `shared`：多个分包共享、优先进入公共依赖区域的 npm 依赖。

## 4. 策略 API

### 4.1 策略工厂

策略工厂命名固定为 `createStrategy`：

```ts
const decorationStrategy = createStrategy({
  name: 'decoration',
  groups: [
    {
      id: 'decoration-basic',
      dependencies: [
        '@xiaoe/shop-decoration-basic',
        '@xiaoe/mp_course_fe',
        '@xiaoe/shop-decoration-common',
      ],
      subpackage: 'pages-decoration-basic',
      move: {
        dependencies: 'static',
        mainCopy: 'removeIfUnused',
      },
    },
  ],
})
```

策略分组字段保持：

```ts
id
dependencies
subpackage
move
```

### 4.2 搬迁语义

```ts
move: {
  dependencies: 'static',
  mainCopy: 'removeIfUnused',
}
```

- `move.dependencies: 'direct'`：只搬迁声明的 npm 依赖。
- `move.dependencies: 'static'`：同时搬迁构建产物中可解析的静态依赖闭包。
- `move.mainCopy: 'keep'`：始终保留主包副本。
- `move.mainCopy: 'removeIfUnused'`：只有主包已不再使用时，删除主包副本。

### 4.3 多策略优先级与冲突

`dependencies.strategy` 支持单个策略或多个策略：

```ts
dependencies: {
  strategy: [decorationStrategy, sharedRuntimeStrategy],
}
```

规则：

1. 按数组顺序匹配。
2. 首个命中策略生效。
3. 后续策略同样命中时，不得覆盖首个策略。
4. 发生多策略命中时，输出 `[strategy-conflict]` 警告。
5. 警告和报告必须记录依赖、首个生效策略、被忽略策略及最终分包归属。

## 5. 报告、缓存与环境变量

### 5.1 固定缓存目录

插件报告目录固定为：

```text
node_modules/.cache/zero-wechat-optimizer
```

不提供 `report.directory` 或等价配置，不支持业务项目修改该目录。

`wechat-inspector-legacy` 不再接受 `--report-dir`，`zero-wechat-analyze` 不再接受 `--output`。两个 CLI 均以当前工作目录下的固定缓存目录读写报告；分析器使用 `--snapshot before | after` 选择体积报告文件。

### 5.2 报告配置

```ts
report: {
  graph: {
    before: true,
    plan: true,
    after: true,
  },
  decisions: true,
}
```

- `before`：优化前的依赖关系。
- `plan`：优化器完成归属和策略计算后的依赖关系。
- `after`：最终小程序构建产物中的真实依赖关系。

内部 schema 可以继续使用 `raw/core/final` 标记，但不得作为公开配置字段或公开文件名。

### 5.3 固定报告文件名

```text
dependency-graph.before.json
dependency-graph.plan.json
dependency-graph.after.json
strategy-decisions.json
wechat-size.before.json
wechat-size.after.json
```

### 5.4 环境变量

```text
ZERO_UNIAPP_OPTIMIZER=false
```

该变量关闭 `features.packageSplit`、`features.asyncImport` 和 `features.asyncComponent`，仅用于构建 before 报告。

## 6. 消费项目命令

小程序项目使用以下 npm scripts：

```text
build:mp-weixin
build:mp-weixin:before
analyze:optimizer:before
analyze:optimizer:after
compare:optimizer
inspect:optimizer
```

- `build:mp-weixin` 始终构建优化后的最终产物并输出 `wechat-size.after.json`。
- `build:mp-weixin:before` 设置 `ZERO_UNIAPP_OPTIMIZER=false`，只用于生成 `wechat-size.before.json`。
- `analyze:optimizer:before` 与 `analyze:optimizer:after` 分别传入 `--snapshot before` 和 `--snapshot after`；不得指定自定义输出路径。
- `compare:optimizer` 先执行 before 构建，再执行默认优化构建，最终 `dist/build/mp-weixin` 保留优化后的产物。
- `inspect:optimizer` 使用 `wechat-inspector-legacy run` 启动本地只读页面。
- 上述命令不得上传 ZIP 或调用微信 CI；微信 CI 构建继续通过专用脚本显式执行。

## 7. 公开类型

```ts
OptimizerOptions
LoggerOptions
ReportOptions
Strategy
StrategyContext
StrategyOptions
StrategyGroup
MoveOptions
MainCopyPolicy
```

不再导出带有 `NodeModules`、`Optimization` 等重复前缀的旧类型名。

## 8. 迁移与验收

### 8.1 迁移范围

- 重命名 workspace 根目录和所有子包目录。
- 重命名所有 `package.json` 包名、bin、README、根目录文档、链接脚本和本地链接状态。
- 重命名小程序项目的依赖、Vite import、插件配置、环境变量、缓存目录和 npm scripts。
- 更新 Inspector、MCP、分析器对固定报告文件名的读取逻辑。
- 删除所有 `@uni-ku/*`、旧配置字段、旧 CLI 和旧报告文件名的兼容代码。

### 8.2 验收标准

1. `pnpm test` 和 `pnpm build` 在新 workspace 路径下通过。
2. 本地链接后，小程序项目只能从 `@zero/*` 引入 3 个包，`npx --no-install` 不访问 npm registry。
3. `npm run compare:optimizer` 生成固定的 before/after 报告，最终保留优化后的构建产物。
4. `npm run inspect:optimizer` 能展示 before、plan、after 图，以及 before/after 包体积对比。
5. 多个策略冲突时，首个策略生效，并出现可查询的 `[strategy-conflict]` 诊断。
6. `rg '@uni-ku|bundle-optimizer|uniapp-wechat-analyzer|static-dependency-graph|wechat-analysis'` 在允许的历史文档外没有旧公开引用。

## 9. 非目标

- 不改变现有分包算法、构建产物迁移逻辑或微信小程序运行时边界。
- 不通过修改构建产物修复源码问题。
- 不上传 ZIP，不在本次重命名中接入微信 CI 发布流程。
- 不增加旧 API 的运行时兼容层。
