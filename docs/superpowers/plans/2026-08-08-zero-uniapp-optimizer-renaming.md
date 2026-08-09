# `@zero` uni-app 优化工具命名重构实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 `superpowers:subagent-driven-development` 或 `superpowers:executing-plans` 逐任务实现此计划。当前计划只描述实施步骤，不执行 Git commit；实现阶段必须保留现有未提交业务改动。

**目标：** 将优化插件、Inspector、微信产物分析器和消费项目统一迁移到 `@zero/*` 命名空间，并用已确认的语义化配置替代旧的内部实现命名。

**架构：** 保持三个 npm 子包的职责边界不变。核心插件仍负责 Vite/uni-app 分包优化，Inspector 仍负责只读报告、可视化和 MCP，微信分析器仍负责构建产物体积分析；本次只重构公开命名、配置解析、报告文件契约和本地消费链路。多策略继续按声明顺序匹配，首个命中结果生效，后续命中产生冲突诊断。

**技术栈：** TypeScript、Vite、Rollup、uni-app、pnpm workspace、Vitest、tsdown、Node.js CLI。

---

## 文件变更总览

### Workspace 与脚本

- 重命名目录：
  - `packages/bundle-optimizer` → `packages/wechat-optimizer`
  - `packages/bundle-optimizer-inspector` → `packages/wechat-optimizer-inspector`
  - `packages/uniapp-wechat-analyzer` → `packages/wechat-artifact-analyzer`
- 修改：`package.json`
- 修改：`pnpm-workspace.yaml`
- 修改：`scripts/link-utils.mjs`
- 修改：`scripts/link-app.mjs`
- 修改：`scripts/unlink-app.mjs`
- 修改：`scripts/*.test.mjs`
- 修改：`pnpm-lock.yaml`

### 核心插件

- 修改：`packages/wechat-optimizer/package.json`
- 修改：`packages/wechat-optimizer/README.md`
- 修改：`packages/wechat-optimizer/src/index.ts`
- 修改：`packages/wechat-optimizer/src/type.d.ts`
- 修改：`packages/wechat-optimizer/src/common/ParseOptions.ts`
- 修改：`packages/wechat-optimizer/src/common/Logger.ts`
- 修改：`packages/wechat-optimizer/src/plugin/subpackages-optimization.ts`
- 修改：`packages/wechat-optimizer/src/utils/uniapp/config.ts`
- 修改：`packages/wechat-optimizer/src/utils/uniapp/node-modules-package-strategy.ts`
- 修改：`packages/wechat-optimizer/src/utils/uniapp/node-modules-strategy.ts`
- 修改：`packages/wechat-optimizer/src/utils/uniapp/node-modules-relocation.ts`
- 修改：`packages/wechat-optimizer/src/utils/uniapp/optimization-report.ts`
- 修改：核心插件对应的 `*.test.ts` 文件，覆盖新字段、固定报告名和策略冲突。

### Inspector

- 修改：`packages/wechat-optimizer-inspector/package.json`
- 修改：`packages/wechat-optimizer-inspector/README.md`
- 修改：`packages/wechat-optimizer-inspector/src/cli.ts`
- 修改：`packages/wechat-optimizer-inspector/src/report.ts`
- 修改：`packages/wechat-optimizer-inspector/src/server.ts`
- 修改：`packages/wechat-optimizer-inspector/src/mcp.ts`
- 修改：`packages/wechat-optimizer-inspector/src/visualize.ts`
- 修改：`packages/wechat-optimizer-inspector/src/report.test.ts`
- 修改：`packages/wechat-optimizer-inspector/src/server.test.ts`
- 修改：`packages/wechat-optimizer-inspector/src/mcp.test.ts`
- 修改：`packages/wechat-optimizer-inspector/src/visualize.test.ts`

### 微信产物分析器

- 修改：`packages/wechat-artifact-analyzer/package.json`
- 修改：`packages/wechat-artifact-analyzer/README.md`
- 修改：`packages/wechat-artifact-analyzer/src/cli.ts`
- 修改：`packages/wechat-artifact-analyzer/src/artifact-analysis.ts`
- 修改：`packages/wechat-artifact-analyzer/src/types.ts`
- 修改：`packages/wechat-artifact-analyzer/src/artifact-analysis.test.ts`

### 消费项目

- 修改：`/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/vite.config.mts`
- 修改：`/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/package.json`
- 修改：`/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/pnpm-lock.yaml`
- 修改：`/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/docs/rules.md`

---

### 任务 1：重命名 workspace 和发布包

**文件：**
- 重命名：`packages/bundle-optimizer` → `packages/wechat-optimizer`
- 重命名：`packages/bundle-optimizer-inspector` → `packages/wechat-optimizer-inspector`
- 重命名：`packages/uniapp-wechat-analyzer` → `packages/wechat-artifact-analyzer`
- 修改：`package.json`
- 修改：`pnpm-workspace.yaml`
- 修改：`scripts/link-utils.mjs`
- 修改：`scripts/link-app.mjs`
- 修改：`scripts/unlink-app.mjs`
- 测试：`scripts/*.test.mjs`

- [ ] **步骤 1：编写 workspace 命名断言**

在 workspace 工具测试中增加以下断言，确保包目录、包名和 bin 完全一致：

```js
assert.equal(optimizer.name, '@zero/wechat-optimizer')
assert.equal(inspector.name, '@zero/wechat-optimizer-inspector')
assert.equal(analyzer.name, '@zero/wechat-artifact-analyzer')
assert.equal(inspector.bin['wechat-inspector-legacy'], 'dist/cli.mjs')
assert.equal(analyzer.bin['zero-wechat-analyze'], 'dist/cli.mjs')
```

- [ ] **步骤 2：运行失败测试确认旧命名仍存在**

运行：

```bash
pnpm test:workspace-tools
```

预期：新增断言失败，输出当前仍为 `@uni-ku/*` 或旧 bin。

- [ ] **步骤 3：执行目录和 manifest 重命名**

执行：

```bash
mv packages/bundle-optimizer packages/wechat-optimizer
mv packages/bundle-optimizer-inspector packages/wechat-optimizer-inspector
mv packages/uniapp-wechat-analyzer packages/wechat-artifact-analyzer
```

将根包改为 `@zero/wechat-optimizer-workspace`，将 3 个子包改为规格中的 `@zero/*` 包名，并更新各子包 bin 字段。

- [ ] **步骤 4：更新 workspace 工具和链接目标**

将链接工具中的默认包名、包目录解析、状态文件和 `.bin` 链接改为新包名：

```js
const defaultPackageName = '@zero/wechat-optimizer'
const inspectorBin = 'wechat-inspector-legacy'
const analyzerBin = 'zero-wechat-analyze'
```

链接工具必须拒绝覆盖已有非工具创建的路径，保持现有安全行为。

- [ ] **步骤 5：更新锁文件并运行通过测试**

运行：

```bash
pnpm install --lockfile-only
pnpm test:workspace-tools
```

预期：workspace 工具测试通过，输出中不再出现新的 `@uni-ku/*` 包名。

### 任务 2：重构核心插件配置类型和入口

**文件：**
- 修改：`packages/wechat-optimizer/src/type.d.ts`
- 修改：`packages/wechat-optimizer/src/common/ParseOptions.ts`
- 修改：`packages/wechat-optimizer/src/index.ts`
- 修改：`packages/wechat-optimizer/src/public-api.test.ts`
- 修改：`packages/wechat-optimizer/src/common/ParseOptions.test.ts`

- [ ] **步骤 1：增加新配置的类型测试**

在 public API 测试中使用新配置，确保 TypeScript 和运行时解析都接受以下结构：

```ts
const options = new ParseOptions({
  features: {
    packageSplit: true,
    asyncImport: true,
    asyncComponent: true,
  },
  mainPackage: {
    modules: ['hooks/useBindPhoneGuide.ts'],
    dependencies: ['@scope/shared'],
  },
  dependencies: {
    strategy: [],
    exclude: ['@scope/keep'],
    shared: ['@scope/shared'],
  },
  experimental: { copyToSubpackages: [] },
  report: {
    graph: { before: true, plan: true, after: true },
    decisions: true,
  },
  chunkPriority: 'optimizer',
  logger: { debug: [], summary: true },
})
expect(options.features.packageSplit).toBe(true)
expect(options.report.graph.after).toBe(true)
```

- [ ] **步骤 2：运行失败测试**

运行：

```bash
pnpm --filter @zero/wechat-optimizer test -- src/public-api.test.ts src/common/ParseOptions.test.ts
```

预期：新包尚未生成或新字段尚未解析时失败。

- [ ] **步骤 3：替换公开类型**

在 `src/type.d.ts` 中将公开类型改为：

```ts
export interface OptimizerOptions {
  features?: FeaturesOptions
  mainPackage?: MainPackageOptions
  dependencies?: DependenciesOptions
  experimental?: ExperimentalOptions
  report?: ReportOptions
  chunkPriority?: 'optimizer' | 'user'
  logger?: boolean | LoggerOptions
}
export interface FeaturesOptions { packageSplit?: boolean, asyncImport?: boolean, asyncComponent?: boolean }
export interface MainPackageOptions { modules?: readonly string[], dependencies?: readonly string[] }
export interface DependenciesOptions { strategy?: Strategy | readonly Strategy[], exclude?: readonly string[], shared?: readonly string[] }
export interface ExperimentalOptions { copyToSubpackages?: readonly string[] }
export type LogCategory = 'moved' | 'common-fallback' | 'default' | 'uni-skipped'
export interface LoggerOptions { debug?: readonly LogCategory[], summary?: boolean }
export interface ReportOptions { graph?: { before?: boolean, plan?: boolean, after?: boolean }, decisions?: boolean }
export interface StrategyOptions { name?: string, groups?: readonly StrategyGroup[] }
export interface StrategyGroup { id: string, dependencies: readonly string[], subpackage?: string, move?: MoveOptions }
export interface MoveOptions { dependencies?: 'direct' | 'static', mainCopy?: 'keep' | 'removeIfUnused' }
export type Strategy = (context: StrategyContext) => StrategyResult | undefined
export interface StrategyConflict { strategyName: string, group?: string, effective: false }
export interface StrategyResult { chunk?: string, subpackages?: readonly string[], group?: string, move?: MoveOptions, conflicts?: readonly StrategyConflict[] }
```

删除旧的 `OptimizationOptions`、`NodeModulesStrategy`、`NodeModulesRelocationStrategy` 等公开类型导出，不增加旧别名。

- [ ] **步骤 4：实现配置解析映射**

将解析逻辑固定为以下字段：

```ts
const features = options.features ?? {}
const mainPackage = options.mainPackage ?? {}
const dependencies = options.dependencies ?? {}
const report = options.report ?? {}
const logger = options.logger ?? true
```

`features` 缺省时保持原有默认开启行为，`logger: true | false` 保持已确认的简写行为。

- [ ] **步骤 5：运行核心测试与构建**

运行：

```bash
pnpm --filter @zero/wechat-optimizer test
pnpm --filter @zero/wechat-optimizer build
```

预期：核心插件全部测试通过，并生成新包 `dist`。

### 任务 3：实现策略组、搬迁选项和多策略冲突

**文件：**
- 修改：`packages/wechat-optimizer/src/utils/uniapp/node-modules-package-strategy.ts`
- 修改：`packages/wechat-optimizer/src/utils/uniapp/node-modules-strategy.ts`
- 修改：`packages/wechat-optimizer/src/utils/uniapp/node-modules-relocation.ts`
- 修改：`packages/wechat-optimizer/src/plugin/subpackages-optimization.ts`
- 修改：`packages/wechat-optimizer/src/utils/uniapp/node-modules-package-strategy.test.ts`
- 修改：`packages/wechat-optimizer/src/utils/uniapp/node-modules-strategy.test.ts`
- 修改：`packages/wechat-optimizer/src/utils/uniapp/node-modules-relocation.test.ts`

- [ ] **步骤 1：增加 `createStrategy` 和多策略冲突测试**

测试必须覆盖首个策略生效、后续策略冲突但不覆盖：

```ts
const first = createStrategy({ name: 'first', groups: [{ id: 'a', dependencies: ['pkg'] }] })
const second = createStrategy({ name: 'second', groups: [{ id: 'b', dependencies: ['pkg'] }] })
const result = resolveStrategy([first, second], context)

expect(result.strategyName).toBe('first')
expect(result.chunk).toBe('pages-a')
expect(result.conflicts).toEqual([
  expect.objectContaining({ strategyName: 'second', effective: false }),
])
```

- [ ] **步骤 2：运行失败测试**

运行：

```bash
pnpm --filter @zero/wechat-optimizer test -- src/utils/uniapp/node-modules-strategy.test.ts
```

预期：当前实现尚未暴露冲突列表或仍以旧字段解析，测试失败。

- [ ] **步骤 3：实现新策略字段解析**

将策略组读取固定为：

```ts
const packages = group.dependencies
const targetSubpackage = group.subpackage ?? inferSubpackage(group.id)
const moveOptions = group.move ?? {}
```

将迁移选项归一化为：

```ts
const includeDependencies = moveOptions.dependencies ?? 'direct'
const mainCopy = moveOptions.mainCopy ?? 'removeIfUnused'
```

`'static'` 才构建并使用静态构建产物依赖闭包；`'direct'` 只迁移命中的依赖。`'removeIfUnused'` 必须继续执行现有的主包引用检查，不得无条件删除主包副本。

同时将 `resolveNodeModulesStrategy` 重命名并导出为 `resolveStrategy`，其返回值定义为 `StrategyResult`，包含首个命中结果和 `conflicts` 诊断数组。

- [ ] **步骤 4：实现首个命中和冲突诊断**

策略求值必须保留所有命中结果，但选择第一个：

```ts
const matches = strategies.flatMap(strategy => {
  const result = strategy(context)
  return result ? [{ strategy, result }] : []
})
const effective = matches[0]
const conflicts = matches.slice(1)
```

构建日志输出 `[strategy-conflict]`，报告记录生效策略和被忽略策略。后续策略不得改变 `effective.result`。

- [ ] **步骤 5：运行策略与迁移测试**

运行：

```bash
pnpm --filter @zero/wechat-optimizer test -- src/utils/uniapp/node-modules-package-strategy.test.ts src/utils/uniapp/node-modules-strategy.test.ts src/utils/uniapp/node-modules-relocation.test.ts
```

预期：多策略首个命中、冲突警告、静态依赖迁移和 `removeIfUnused` 测试全部通过。

### 任务 4：重构报告契约和 Inspector 消费端

**文件：**
- 修改：`packages/wechat-optimizer/src/utils/uniapp/optimization-report.ts`
- 修改：`packages/wechat-optimizer-inspector/src/report.ts`
- 修改：`packages/wechat-optimizer-inspector/src/cli.ts`
- 修改：`packages/wechat-optimizer-inspector/src/mcp.ts`
- 修改：`packages/wechat-optimizer-inspector/src/server.ts`
- 修改：`packages/wechat-optimizer-inspector/src/visualize.ts`
- 修改：`packages/wechat-optimizer-inspector/src/report.test.ts`
- 修改：`packages/wechat-optimizer-inspector/src/mcp.test.ts`
- 修改：`packages/wechat-optimizer-inspector/src/server.test.ts`
- 修改：`packages/wechat-optimizer-inspector/src/visualize.test.ts`

- [ ] **步骤 1：增加固定文件名测试**

报告读取测试必须只使用新文件名：

```ts
expect(loadOptimizerReports(reportDir).before).toBeDefined()
expect(loadOptimizerReports(reportDir).plan).toBeDefined()
expect(loadOptimizerReports(reportDir).after).toBeDefined()
expect(loadOptimizerReports(reportDir).decisions).toBeDefined()
```

- [ ] **步骤 2：实现 before/plan/after 映射**

内部 schema 可以保留技术字段，但对 Inspector 模型统一暴露：

```ts
stages: {
  before: load('dependency-graph.before.json'),
  plan: load('dependency-graph.plan.json'),
  after: load('dependency-graph.after.json'),
}
```

不能再自动回退到旧 `wechat-analysis.json` 或旧图文件名。`wechat-inspector-legacy run` 不再接受 `--report-dir`，始终从当前工作目录的 `node_modules/.cache/zero-wechat-optimizer` 读取报告。

- [ ] **步骤 3：迁移体积报告读取**

体积对比固定读取：

```ts
const before = read('wechat-size.before.json')
const after = read('wechat-size.after.json')
```

Inspector 必须按 package root 对齐 before/after，继续展示总包、主包和每个分包的字节数、文件数、差值和变化百分比。

- [ ] **步骤 4：迁移 MCP 和可视化文案**

MCP resource、summary 和可视化页面统一使用 `before`、`plan`、`after`、`strategy decisions` 等新语义。策略冲突作为单独诊断返回，不混入四类详细日志分类。

- [ ] **步骤 5：运行 Inspector 测试与构建**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test
pnpm --filter @zero/wechat-optimizer-inspector build
```

预期：报告、MCP、服务和可视化测试全部通过。

### 任务 5：迁移微信产物分析器与消费者项目

**文件：**
- 修改：`packages/wechat-artifact-analyzer/package.json`
- 修改：`packages/wechat-artifact-analyzer/src/cli.ts`
- 修改：`packages/wechat-artifact-analyzer/src/artifact-analysis.ts`
- 修改：`packages/wechat-artifact-analyzer/src/artifact-analysis.test.ts`
- 修改：`/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/vite.config.mts`
- 修改：`/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/package.json`
- 修改：`/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/pnpm-lock.yaml`
- 修改：`/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/docs/rules.md`

- [ ] **步骤 1：迁移分析器 bin 和报告输出参数**

分析器 bin 改为：

```json
{
  "bin": {
    "zero-wechat-analyze": "dist/cli.mjs"
  }
}
```

CLI 使用固定输出目录和快照名：

```bash
zero-wechat-analyze analyze \
  --artifact-dir dist/build/mp-weixin \
  --snapshot after
```

`zero-wechat-analyze` 不再接受 `--output`；`before` 和 `after` 分别固定写入 `wechat-size.before.json` 与 `wechat-size.after.json`。

- [ ] **步骤 2：更新 Vite 配置**

消费者配置改为：

```ts
import Optimization, { createStrategy } from '@zero/wechat-optimizer'

const optimizerEnabled = process.env.ZERO_UNIAPP_OPTIMIZER !== 'false'

Optimization({
  features: {
    packageSplit: optimizerEnabled,
    asyncImport: optimizerEnabled,
    asyncComponent: optimizerEnabled,
  },
  mainPackage: {
    modules: ['hooks/useBindPhoneGuide.ts', 'hooks/useShopStatus.ts'],
    dependencies: ['@xiaoe/mp_course_fe'],
  },
  dependencies: {
    strategy: decorationStrategy,
    exclude: [],
    shared: [],
  },
  report: { graph: { before: true, plan: true, after: true }, decisions: true },
  chunkPriority: 'optimizer',
  logger: { debug: [], summary: true },
})
```

- [ ] **步骤 3：更新 npm scripts**

消费者项目必须包含：

```json
{
  "build:mp-weixin:before": "npm run check:iconfont && npm run patch:pkg-types && cross-env ZERO_UNIAPP_OPTIMIZER=false uni build -p mp-weixin -m debug && (npm run check:size || true) && npm run analyze:optimizer:before",
  "analyze:optimizer:before": "npx --no-install zero-wechat-analyze analyze --artifact-dir dist/build/mp-weixin --snapshot before",
  "analyze:optimizer:after": "npx --no-install zero-wechat-analyze analyze --artifact-dir dist/build/mp-weixin --snapshot after",
  "compare:optimizer": "npm run build:mp-weixin:before && npm run build:mp-weixin",
  "inspect:optimizer": "wechat-inspector-legacy run"
}
```

原有 `build:mp-weixin` 继续是优化后的默认构建，不上传 ZIP。

- [ ] **步骤 4：更新应用规则文档**

在 `docs/rules.md` 中替换旧包名、旧缓存目录、旧报告文件名和旧命令，并说明：

```text
before = 优化前依赖图和包体积
plan   = 优化计划依赖图
after  = 优化后真实构建产物和包体积
```

- [ ] **步骤 5：执行消费者构建验证**

运行：

```bash
pnpm --filter @zero/wechat-artifact-analyzer test
pnpm --filter @zero/wechat-artifact-analyzer build
pnpm link:app -- --app-dir /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni --package @zero/wechat-optimizer
pnpm link:app -- --app-dir /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni --package @zero/wechat-optimizer-inspector
pnpm link:app -- --app-dir /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni --package @zero/wechat-artifact-analyzer
npm run compare:optimizer
npm run inspect:optimizer
```

预期：`npx --no-install zero-wechat-analyze` 和 `npx --no-install wechat-inspector-legacy` 均直接使用本地链接包，最终产物保持在 `dist/build/mp-weixin`。

### 任务 6：全量校验和旧名清理

**文件：**
- 修改：所有 workspace README、文档、测试、链接状态和锁文件中的旧公开引用。
- 测试：workspace 全量测试、构建、消费者构建。

- [ ] **步骤 1：扫描旧引用**

运行：

```bash
rg -n --glob '!node_modules/**' --glob '!dist/**' \
  '@uni-ku|bundle-optimizer|uniapp-wechat-analyzer|static-dependency-graph|artifact-dependency-graph|wechat-analysis|manualChunksPriority|mainShared|nodeModules|replicate|graphStages|verbose|count' \
  . /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni
```

预期：没有旧公开包名、旧 CLI、旧配置字段、旧缓存目录或旧报告文件名；历史设计文档可以保留，但必须标注为历史记录。

- [ ] **步骤 2：运行 workspace 测试与构建**

运行：

```bash
pnpm test
pnpm build
git diff --check
```

预期：3 个 workspace 子包测试和构建全部通过，`git diff --check` 无输出。

- [ ] **步骤 3：运行消费者前后构建**

运行：

```bash
cd /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni
npm run compare:optimizer
npm run inspect:optimizer -- --port 0
```

预期：固定目录生成以下文件：

```text
node_modules/.cache/zero-wechat-optimizer/
├── dependency-graph.before.json
├── dependency-graph.plan.json
├── dependency-graph.after.json
├── strategy-decisions.json
├── wechat-size.before.json
└── wechat-size.after.json
```

### 计划自检

- 规格中的包名、目录、CLI、配置、策略冲突、报告、缓存、环境变量、类型、scripts 和验收标准均有对应任务。
- 计划中不含禁用占位词，也没有未定义的文件名占位符。
- `before / plan / after` 只作为公开报告语义；内部 schema 映射和构建阶段命名必须在任务 4 中统一处理。
- `strategy` 既支持单个 `Strategy`，也支持 `readonly Strategy[]`；冲突结果使用首个命中策略，后续策略只产生诊断。
- 本计划不包含 Git commit，因为当前工作区存在用户已有未提交改动，且本轮未明确要求提交。
