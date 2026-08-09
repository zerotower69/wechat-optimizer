# 本地链接与优化分析工具实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 在不修改 `psy-sdk-uni` 源码和构建配置的前提下，将本地构建的优化插件安全链接到小程序工程，并完善报告消费、可视化、MCP 和微信构建产物分析能力。

**架构：** `@uni-ku/bundle-optimizer` 只负责 Vite/uni-app 构建期优化和报告输出；`@uni-ku/bundle-optimizer-inspector` 读取报告并提供 CLI、可视化页面和只读 MCP；`@uni-ku/uniapp-wechat-analyzer` 独立解析微信小程序产物。根 workspace 使用 Node ESM 脚本管理 `pnpm link`，通过状态文件记录并保护消费者工程原有状态。

**技术栈：** pnpm workspace、TypeScript、Node.js ESM、Vite/Rollup、Vue 3、Vitest、MCP SDK（Inspector 可选依赖）、微信 `app.json` 静态分析。

---

### 任务 1：公开优化策略 API

**文件：**
- 修改：`packages/bundle-optimizer/src/index.ts`
- 修改：`packages/bundle-optimizer/src/utils/uniapp/node-modules-strategy.ts`
- 创建：`packages/bundle-optimizer/src/public-api.test.ts`

- [ ] **步骤 1：编写失败测试**

```ts
import Optimization, {
  createNodeModulesPackagePlacementStrategy,
} from './index'

it('exports the plugin and public node_modules strategy factory', () => {
  expect(typeof Optimization).toBe('function')
  expect(typeof createNodeModulesPackagePlacementStrategy).toBe('function')
})
```

- [ ] **步骤 2：运行测试确认入口缺少公开导出**

运行：`pnpm --filter @uni-ku/bundle-optimizer test -- src/public-api.test.ts`

预期：测试因 `createNodeModulesPackagePlacementStrategy` 未导出而失败。

- [ ] **步骤 3：从包入口导出稳定 API**

将现有策略工厂从 `src/utils/uniapp/node-modules-strategy.ts` 以命名导出形式接入 `src/index.ts`，保持默认插件导出不变；不得让消费者依赖 `src/utils` 深路径。

- [ ] **步骤 4：运行入口测试**

运行：`pnpm --filter @uni-ku/bundle-optimizer test -- src/public-api.test.ts`

预期：PASS。

### 任务 2：实现可逆的 `link:app` / `unlink:app`

**文件：**
- 创建：`scripts/link-app.mjs`
- 创建：`scripts/unlink-app.mjs`
- 修改：`package.json`
- 创建：`src/link-app.test.ts`

- [ ] **步骤 1：定义命令参数和状态格式测试**

测试临时消费者项目、包目录和状态目录，覆盖：目标目录校验、本地 `dist/index.mjs` 存在性、已是同目标软链接时幂等、非链接目录拒绝覆盖、解除时只删除本次创建的链接。

- [ ] **步骤 2：运行链接测试确认命令尚不存在**

运行：`pnpm test:workspace-tools -- src/link-app.test.ts`

预期：脚本入口或测试模块不存在而失败。

- [ ] **步骤 3：实现安全链接脚本**

`link-app.mjs` 接受 `--app-dir`、`--package`，解析 workspace 包目录，检查构建产物和目标 `node_modules`，只在目标不存在或已指向同一包时创建链接；遇到文件、目录或其他链接来源时返回非零状态。状态写入 workspace `.cache/uni-ku-local-links/<app-hash>.json`，记录原路径、目标路径、真实包路径、创建时间和原状态摘要。

- [ ] **步骤 4：实现安全解除脚本**

`unlink-app.mjs` 读取状态文件，确认目标仍是记录的链接后再删除；目标已被替换时拒绝静默删除，并给出恢复提示。成功解除后删除对应状态文件。

- [ ] **步骤 5：接入根脚本并运行测试**

在根 `package.json` 增加 `link:app`、`unlink:app`、`test:workspace-tools`，运行：`pnpm test:workspace-tools`。

预期：链接、幂等、拒绝覆盖和解除场景全部 PASS。

### 任务 3：增加临时消费者入口验证工具

**文件：**
- 创建：`scripts/check-consumer-entry.mjs`
- 创建：`scripts/switch-consumer-entry.mjs`
- 创建：`scripts/restore-consumer-entry.mjs`
- 修改：`README.md`
- 创建：`src/consumer-entry.test.ts`

- [ ] **步骤 1：编写入口识别和恢复测试**

测试只识别包含 `@uni-ku/bundle-optimizer` 的 import，保存完整文件内容和校验摘要；源码入口、已切换入口、包含未提交改动的文件分别得到明确结果。

- [ ] **步骤 2：实现只读检查和可逆切换**

默认只读检查；显式传入 `--write` 才允许切换。切换前将备份写入 workspace 状态目录，不修改小程序 `package.json`、锁文件或其他配置。恢复时校验当前内容未被第三方改写，再还原备份。

- [ ] **步骤 3：补充文档示例**

文档明确说明 `pnpm link` 不会自动改变 import，只有消费者明确允许时才使用入口切换脚本；真实验证命令固定为 `npm run build:mp-weixin`，不得用 pure 构建替代。

### 任务 4：完善 Inspector 报告索引与 `visualize` CLI

**文件：**
- 修改：`packages/bundle-optimizer-inspector/src/report.ts`
- 修改：`packages/bundle-optimizer-inspector/src/index.ts`
- 修改：`packages/bundle-optimizer-inspector/src/cli.ts`
- 修改：`packages/bundle-optimizer-inspector/src/report.test.ts`
- 创建：`packages/bundle-optimizer-inspector/src/visualize.ts`

- [ ] **步骤 1：测试四阶段报告加载和可视化数据归一化**

覆盖 `raw/core/final` 图、策略决策、微信分析报告缺失和存在两种情况，输出稳定的节点、边、分包和体积对比数据。

- [ ] **步骤 2：实现报告索引 API**

暴露 `loadOptimizationReport`、`createVisualizationModel` 和 `findCrossSubpackageReferences`，保留原有 summary API；所有文件读取限制在用户传入的报告目录内。

- [ ] **步骤 3：实现 `visualize` 命令**

`visualize --report-dir <dir> --output <file>` 生成单个可离线打开的 HTML，默认不启动服务器；HTML 内嵌归一化 JSON 和轻量 SVG/CSS/原生脚本，展示阶段切换、节点/边、跨分包引用和优化前后统计。

- [ ] **步骤 4：运行 Inspector 测试和构建**

运行：`pnpm --filter @uni-ku/bundle-optimizer-inspector test`、`pnpm --filter @uni-ku/bundle-optimizer-inspector build`。

预期：测试和构建均成功，并能生成可打开的 HTML 文件。

### 任务 5：实现 Inspector 只读 MCP Server

**文件：**
- 创建：`packages/bundle-optimizer-inspector/src/mcp.ts`
- 修改：`packages/bundle-optimizer-inspector/src/cli.ts`
- 修改：`packages/bundle-optimizer-inspector/src/index.ts`
- 修改：`packages/bundle-optimizer-inspector/package.json`
- 创建：`packages/bundle-optimizer-inspector/src/mcp.test.ts`

- [ ] **步骤 1：编写 MCP 工具契约测试**

覆盖工具：`inspect_dependency_graph`、`compare_optimization_stages`、`find_cross_subpackage_references`、`get_strategy_decisions`；覆盖报告目录不存在、报告缺失和正常结果。

- [ ] **步骤 2：实现只读 MCP 服务器**

使用 stdio transport，所有工具只读取报告目录；暴露 `optimizer://reports/{buildId}/raw`、`core`、`final`、`summary` 资源和 `diagnose_subpackage_optimization` Prompt。服务器不得执行构建、删除、源码写入或任意路径读取。

- [ ] **步骤 3：接入 `mcp` CLI 并保持可选依赖**

将 MCP SDK 放入 Inspector 的依赖边界；未安装 SDK 时 `summary`、`visualize` 仍可工作，`mcp` 命令输出可操作错误并返回非零状态。

- [ ] **步骤 4：运行 MCP 测试和构建**

运行：`pnpm --filter @uni-ku/bundle-optimizer-inspector test`、`pnpm --filter @uni-ku/bundle-optimizer-inspector build`。

预期：只读工具测试 PASS，构建产物包含 MCP 入口。

### 任务 6：合并微信产物分析报告

**文件：**
- 修改：`packages/uniapp-wechat-analyzer/src/index.ts`
- 修改：`packages/uniapp-wechat-analyzer/src/cli.ts`
- 修改：`packages/uniapp-wechat-analyzer/src/report.test.ts`
- 修改：`packages/bundle-optimizer-inspector/src/report.ts`

- [ ] **步骤 1：增加稳定 JSON schema 测试**

验证 `app.json`、`subpackages`/`subPackages`、文件扩展名、文件大小和缺失文件的输出结构；输出可被 Inspector 读取但不改变插件报告。

- [ ] **步骤 2：实现分析报告版本和来源字段**

报告包含 `schemaVersion`、`source`、`artifactDir`、`mainPackage`、`subpackages` 和 `totals`，官方工具检测结果保持 `available`/`unavailable` 明确状态。

- [ ] **步骤 3：接入 Inspector 阶段对比**

当报告目录存在 `wechat-analysis.json` 时，在 summary 和可视化模型中显示主包/分包实际产物统计；不存在时保持兼容，不报错。

### 任务 7：全量验证和真实小程序构建

**文件：**
- 修改：`README.md`
- 修改：`packages/*/README.md`

- [ ] **步骤 1：执行 workspace 构建和测试**

运行：`pnpm install --frozen-lockfile`、`pnpm build`、`pnpm test`、`git diff --check`。

- [ ] **步骤 2：检查插件包边界**

确认 `@uni-ku/bundle-optimizer` 的依赖和发布文件中没有 Vue UI、MCP SDK、微信工具或 Nunjucks；确认 Inspector 和 Analyzer 可单独构建。

- [ ] **步骤 3：构建并链接本地插件**

运行：`pnpm --filter @uni-ku/bundle-optimizer build`，再使用 `pnpm link:app -- --app-dir /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni --package @uni-ku/bundle-optimizer`。不自动修改小程序入口。

- [ ] **步骤 4：在明确切换入口后运行真实构建**

只在入口检查通过并显式生成备份后，将消费者入口切换到 `@uni-ku/bundle-optimizer`，运行：`npm run build:mp-weixin`。检查退出码、报告、构建产物引用路径和 `module is not defined` 风险。

- [ ] **步骤 5：恢复消费者入口并解除链接**

运行恢复脚本和 `pnpm unlink:app`，确认小程序工程回到切换前状态；不提交 Git commit，不清理父仓库无关改动。
