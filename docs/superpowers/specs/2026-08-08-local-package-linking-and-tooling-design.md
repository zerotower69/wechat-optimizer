# uni-app 优化工具多包、本地链接与 MCP 规格

**状态：** 已确认方案，待实现
**日期：** 2026-08-08
**仓库：** `uniapp-opmization`
**消费者项目：** `psy-sdk-uni`

## 1. 背景

当前优化能力已经从单一 Vite 插件扩展为多个相互独立的工具能力：

- uni-app / Vite 构建期分包优化。
- `raw`、`core`、`final` 依赖图和策略报告。
- 微信小程序构建产物包体分析。
- 可视化依赖图和优化前后对比。
- MCP Tools、Resources 和诊断 Prompt。

如果这些能力全部放入 `@uni-ku/bundle-optimizer`，会导致插件安装体积增大、发布边界不清晰、Vite 构建链与分析工具强耦合。因此采用 pnpm workspace 拆分，并确保微信小程序项目可以使用本地构建包进行真实构建验证。

## 2. 目标

### 2.1 包职责

`@uni-ku/bundle-optimizer` 只保留插件能力：

- Vite Plugin 入口。
- uni-app 分包优化。
- `node_modules` 分组和搬迁策略。
- 异步 `import()` 和异步组件处理。
- 主包保护、分包归属和构建期日志。
- 构建期生成 `raw`、`core`、`final` 报告文件。

可视化、MCP 和报告消费逻辑全部放在另一个 npm 包：

```text
@uni-ku/bundle-optimizer-inspector
```

该包负责：

- 报告读取、索引和阶段对比。
- `npx` / `pnpm dlx` 可视化命令。
- Vue 3 依赖图页面。
- MCP Server。
- MCP Tools、Resources 和 Prompt。

微信官方工具封装为独立 npm 包：

```text
@uni-ku/uniapp-wechat-analyzer
```

该包负责：

- 读取微信小程序构建产物。
- 解析 `app.json`、主包、分包和文件大小。
- 检测可选的 `miniprogram-ci`。
- 检测可选的 `miniprogram-automator`。
- 输出结构化 JSON 分析报告。

### 2.2 本地测试目标

必须支持以下开发闭环：

1. 在独立工具仓库本地构建 npm 包。
2. 使用 `pnpm link` 将本地包链接到 `psy-sdk-uni`。
3. 使用真实命令 `npm run build:mp-weixin` 构建小程序。
4. 验证链接包的分包优化行为和构建报告。
5. 测试结束后可以解除链接，恢复消费者项目原有依赖状态。

默认流程不修改小程序源码、页面配置、业务逻辑、`package.json` 或锁文件。

## 3. 非目标

- 不把可视化页面、MCP SDK、微信自动化 SDK 打入 `@uni-ku/bundle-optimizer`。
- 不让 MCP 默认触发 `npm run build:mp-weixin`。
- 不自动修改 `psy-sdk-uni` 的源码和构建配置。
- 不将构建产物复制到小程序 `dist` 目录作为验证依据。
- 不把当前独立仓库与 `psy-sdk-uni` 合并为同一个 Git 仓库。
- 不在本规格中实现在线报告数据库、用户权限和远程构建服务。

## 4. Workspace 结构

```text
uniapp-opmization/
├── package.json
├── pnpm-workspace.yaml
├── pnpm-lock.yaml
├── README.md
├── docs/
│   └── superpowers/specs/
└── packages/
    ├── bundle-optimizer/
    │   ├── package.json
    │   ├── src/
    │   └── README.md
    ├── bundle-optimizer-inspector/
    │   ├── package.json
    │   ├── src/
    │   ├── visualizer/
    │   └── README.md
    └── uniapp-wechat-analyzer/
        ├── package.json
        ├── src/
        └── README.md
```

根目录 `pnpm-workspace.yaml`：

```yaml
packages:
  - packages/*
```

### 4.1 插件包依赖限制

`@uni-ku/bundle-optimizer`：

- 可以依赖 `vite`、`vue`、Rollup 相关类型和插件实现所需的解析工具。
- 不得依赖 `nunjucks`、`@modelcontextprotocol/sdk`、可视化图形库、微信自动化工具。
- `peerDependencies` 中保留宿主项目提供的 `vite` 和 `vue`。
- 只发布插件运行需要的 `dist` 和类型文件。

### 4.2 Inspector 包依赖限制

`@uni-ku/bundle-optimizer-inspector`：

- 可以依赖 Vue 3、Vite、Canvas 图形相关库和 MCP SDK。
- 不得被 `@uni-ku/bundle-optimizer` 反向依赖。
- 通过报告 JSON 与优化插件通信。
- 未来可通过可选依赖接入 `@uni-ku/uniapp-wechat-analyzer`。

### 4.3 微信分析器依赖限制

`@uni-ku/uniapp-wechat-analyzer`：

- 静态构建产物分析不依赖微信自动化工具。
- `miniprogram-ci` 和 `miniprogram-automator` 作为可选依赖或可选 peer dependency。
- 官方工具缺失时，`doctor` 明确输出 unavailable，不影响静态 JSON 分析。
- 不修改源文件和构建产物。

## 5. 本地链接方案

### 5.1 选择 B：`pnpm link`

本地持续开发采用 `pnpm link`，原因：

- 每次重新构建后，消费者可以直接使用本地包的新 `dist`。
- 不需要重复生成和安装 `.tgz`。
- 不默认修改消费者项目的 `package.json` 和锁文件。
- 适合快速迭代插件、报告和构建行为。

但是，`pnpm link` 只建立链接，不负责安装本地包依赖。链接前必须先在独立仓库执行 `pnpm install`，并完成插件构建。

### 5.2 构建本地包

在独立仓库执行：

```bash
cd /Users/zerotower/Desktop/xiaoe-code/心理行业工程/packages/uniapp-opmization
pnpm install
pnpm --filter @uni-ku/bundle-optimizer build
```

构建前置检查：

- `dist/index.mjs` 存在。
- `dist/index.d.mts` 存在。
- 构建时间不早于当前源码变更时间。
- 构建失败时禁止继续链接。

### 5.3 链接到小程序项目

推荐由独立仓库提供脚本：

```bash
pnpm link:app \
  --app-dir /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni \
  --package @uni-ku/bundle-optimizer
```

脚本行为：

1. 校验 `--app-dir` 是目标小程序项目根目录。
2. 校验本地包已经构建。
3. 检查当前包链接或安装状态。
4. 在目标项目的 `node_modules/@uni-ku/bundle-optimizer` 建立 pnpm link。
5. 输出真实链接目标和包版本。
6. 不修改目标项目的源码、`package.json`、锁文件和 `vite.config`。
7. 将链接状态写到独立仓库的缓存目录，而不是小程序项目。

如果需要手工执行，可以使用：

```bash
cd /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni
pnpm link /Users/zerotower/Desktop/xiaoe-code/心理行业工程/packages/uniapp-opmization/packages/bundle-optimizer
```

### 5.4 消费者入口切换

`pnpm link` 不会自动修改消费者的 import。当前 `psy-sdk-uni` 仍使用本地源码入口：

```ts
import Optimization from './plugins/vite-wechat-optimizer/src/index'
```

要验证发布包入口，需要单独增加一个可逆的测试入口切换：

```ts
import Optimization from '@uni-ku/bundle-optimizer'
```

策略配置需要通过插件的公开 API 暴露，禁止消费者依赖 `src/utils` 深层路径。若策略创建函数属于公开能力，应增加明确的导出入口，例如：

```ts
import Optimization, {
  createNodeModulesPackagePlacementStrategy,
} from '@uni-ku/bundle-optimizer'
```

该切换不由 `link:app` 自动执行，避免未经确认改动小程序工程。后续可以增加 `--consumer-entry` 选项，但必须具备备份、差异检查和恢复能力。

### 5.5 构建验证

链接包后，必须使用完整构建命令：

```bash
cd /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni
npm run build:mp-weixin
```

禁止使用 `npm run build:mp-weixin:pure` 替代这次验证。

验证内容：

- 构建进程退出码为 `0`。
- 小程序包体检查通过。
- `raw`、`core`、`final` 报告正常生成。
- `node-modules-strategy-decisions.json` 正常生成。
- 产物没有 `require` 到错误分包路径。
- 微信开发者工具或真实设备没有新增 `module is not defined`、`undefined` 和跨分包路径错误。

### 5.6 解除链接

```bash
pnpm unlink:app \
  --app-dir /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni \
  --package @uni-ku/bundle-optimizer
```

解除脚本必须：

- 只移除本次创建的链接。
- 如果链接前已经存在其他来源，禁止静默覆盖或删除。
- 找不到预期链接目标时返回非零状态。
- 输出解除结果和后续恢复提示。

## 6. 报告和工具链

### 6.1 插件输出

插件只负责在构建期间写出：

```text
node_modules/.cache/uni-ku-bundle-optimizer/
├── static-dependency-graph.raw.json
├── static-dependency-graph.core.json
├── artifact-dependency-graph.final.json
└── node-modules-strategy-decisions.json
```

### 6.2 Inspector CLI

首期命令：

```bash
npx @uni-ku/bundle-optimizer-inspector summary \
  --report-dir node_modules/.cache/uni-ku-bundle-optimizer
```

后续命令：

```bash
npx @uni-ku/bundle-optimizer-inspector visualize \
  --report-dir node_modules/.cache/uni-ku-bundle-optimizer

npx @uni-ku/bundle-optimizer-inspector mcp \
  --report-dir node_modules/.cache/uni-ku-bundle-optimizer
```

### 6.3 MCP 能力

Inspector 的 MCP Server 只读报告，不拥有默认构建权限。

首期 Tools：

- `inspect_dependency_graph`。
- `compare_optimization_stages`。
- `find_cross_subpackage_references`。
- `get_strategy_decisions`。

首期 Resources：

```text
optimizer://reports/{buildId}/raw
optimizer://reports/{buildId}/core
optimizer://reports/{buildId}/final
optimizer://reports/{buildId}/summary
```

首期 Prompt：

```text
diagnose_subpackage_optimization
```

任何能够触发构建、清理目录或修改源码的 Tool 都必须另行设计，并要求显式确认参数。

### 6.4 微信官方工具分析

`@uni-ku/uniapp-wechat-analyzer` 单独读取构建产物：

```bash
npx @uni-ku/uniapp-wechat-analyzer analyze \
  --artifact-dir dist/build/mp-weixin \
  --output node_modules/.cache/uni-ku-bundle-optimizer/wechat-analysis.json
```

`doctor` 用于检查可选工具：

```bash
npx @uni-ku/uniapp-wechat-analyzer doctor
```

静态分析和微信自动化分析的输出合并关系：

```text
bundle optimizer reports
          │
          ├── static dependency graph
          ├── strategy decisions
          └── artifact references

wechat analyzer report
          │
          ├── app.json package roots
          ├── package file sizes
          ├── official tool availability
          └── optional runtime / CI observations
```

## 7. 安全和恢复

- 本地链接命令只接受绝对路径或经过规范化的工作区路径。
- 禁止通过 CLI 参数执行任意 Shell 字符串。
- 目标目录必须是明确的 `psy-sdk-uni` 根目录。
- 默认不覆盖已有非链接包。
- 链接前记录目标包状态，但状态文件放在独立仓库缓存目录。
- 解除链接时检查真实链接目标，防止误删消费者原始依赖。
- MCP 默认只读，构建类能力必须显式确认。
- 日志不打印 Token、私钥和微信 CI 敏感配置。

## 8. 测试要求

### 8.1 包测试

```bash
pnpm build
pnpm test
```

必须覆盖：

- 插件包独立构建。
- Inspector 报告加载和阶段摘要。
- 微信分析器的主包 / 分包解析。
- `subpackages` 和 `subPackages` 兼容。
- 官方工具缺失时的降级行为。

### 8.2 链接测试

测试脚本必须使用临时消费者项目验证：

1. 创建最小 Vite / uni-app 消费者。
2. 构建本地 `@uni-ku/bundle-optimizer`。
3. 建立 pnpm link。
4. 从包入口加载插件和公开策略 API。
5. 解除链接。
6. 确认消费者 `package.json`、锁文件和源码无变化。

### 8.3 真实小程序验证

当切换 `psy-sdk-uni` 的消费者入口后，执行：

```bash
npm run build:mp-weixin
```

该验证是构建行为验证，不等价于微信开发者工具运行时验证。运行时仍需单独检查控制台、页面加载和 `require` 路径。

## 9. 验收标准

- [ ] `@uni-ku/bundle-optimizer` 不包含可视化、MCP 和微信自动化依赖。
- [ ] Inspector 是可视化和 MCP 的唯一 npm 包边界。
- [ ] 微信官方自动化能力只存在于 `@uni-ku/uniapp-wechat-analyzer`。
- [ ] 新 workspace 可以本地构建所有包。
- [ ] `link:app` 可以将本地插件链接到 `psy-sdk-uni/node_modules`。
- [ ] 链接流程默认不修改小程序源码、配置、package manifest 和锁文件。
- [ ] 链接包可以通过完整的 `npm run build:mp-weixin` 验证。
- [ ] Inspector 可以读取插件生成的四类报告。
- [ ] MCP 默认只读，无法隐式触发构建。
- [ ] `unlink:app` 只解除本次创建的链接，不误删消费者原有依赖。

## 10. 实施顺序

1. 完善插件公开导出，移除消费者对 `src/utils` 深层路径的依赖。
2. 实现 Inspector 报告加载、摘要和 `summary` CLI。
3. 实现 `link:app` / `unlink:app` 可逆本地链接命令。
4. 增加最小消费者链接测试。
5. 接入 Vue 3 可视化页面和静态报告生成。
6. 接入 MCP Server、Tools、Resources 和 Prompt。
7. 接入微信分析器结果和运行时诊断。
8. 以 `pnpm pack` 进行发布前安装验证。
