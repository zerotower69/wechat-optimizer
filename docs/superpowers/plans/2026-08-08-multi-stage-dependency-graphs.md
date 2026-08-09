# 多阶段依赖图快照实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans（逐任务实现此计划）。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 为 `vite-uniapp-optimizer` 保留原始、核心和最终三份依赖图快照，并在不破坏现有 `reports.graph` 配置的前提下，为可视化和优化分析提供稳定数据。

**架构：** `raw` 和 `core` 复用现有 Rollup `StaticDependencyGraph` 及其缓存；`raw` 在首次建图后采集，`core` 在策略与分包归属完成后采集。`final` 在 `closeBundle` 完成搬迁和 `app.json` overlay 后扫描真实构建产物，使用独立的 artifact 图模型表达文件位置、静态引用、缺失目标和跨分包同步引用。

**技术栈：** TypeScript、Vite/Rollup、Node.js `fs/path`、Vitest。

---

### 任务 1：定义三阶段快照和报告配置

**文件：**
- 修改：`plugins/vite-uniapp-optimizer/src/type.d.ts`
- 修改：`plugins/vite-uniapp-optimizer/src/common/ParseOptions.ts`
- 修改：`plugins/vite-uniapp-optimizer/src/utils/uniapp/static-dependency-graph.ts`
- 测试：`plugins/vite-uniapp-optimizer/src/utils/uniapp/static-dependency-graph.test.ts`

- [ ] **步骤 1：为阶段和快照补充类型测试**

测试 `StaticDependencyGraph.toSnapshot('raw')` 返回带 `stage` 和 `schemaVersion` 的快照，且默认调用仍返回原始兼容结构。

- [ ] **步骤 2：扩展静态图快照类型**

增加 `raw`、`core`、`final` 阶段类型、快照元数据和可选的模块归属注解；保留现有 `nodes`、`links`、`nodeModules`、`nodeModulePackages` 字段。

- [ ] **步骤 3：扩展报告配置并保持旧字段兼容**

保留 `reports.graph?: boolean | string`，新增 `reports.graphStages`，支持分别配置 `raw`、`core`、`final` 路径或布尔值；保留 `onGraph`，新增 `onGraphStages`。

- [ ] **步骤 4：运行静态图测试**

运行：`npx vitest run plugins/vite-uniapp-optimizer/src/utils/uniapp/static-dependency-graph.test.ts`

预期：所有静态图测试通过，并验证旧快照字段仍存在。

### 任务 2：实现最终构建产物依赖图

**文件：**
- 修改：`plugins/vite-uniapp-optimizer/src/utils/uniapp/artifact-dependency-graph.ts`
- 修改：`plugins/vite-uniapp-optimizer/src/utils/uniapp/index.ts`
- 修改：`plugins/vite-uniapp-optimizer/src/type.d.ts`
- 测试：`plugins/vite-uniapp-optimizer/src/utils/uniapp/artifact-dependency-graph.test.ts`

- [ ] **步骤 1：补充产物图失败场景测试**

测试相对 `require` 目标不存在、跨分包同步 `require`、普通静态依赖和 `usingComponents` 依赖都能被记录，而不是只返回 node_modules 包之间的闭包。

- [ ] **步骤 2：定义统一产物图快照**

输出真实文件节点、静态边、文件所在包根、node_modules 包名、缺失目标和跨分包同步引用诊断；路径统一为相对 `dist` 的 POSIX 路径。

- [ ] **步骤 3：实现 JS/JSON/WXML/WXSS 产物扫描**

扫描 `dist/build/mp-weixin` 下的 JS、JSON、WXML 和 WXSS，解析相对 `require`、`usingComponents` 和可识别的静态资源引用；无法静态解析的动态请求写入诊断，不伪造目标节点。

- [ ] **步骤 4：运行产物图测试**

运行：`npx vitest run plugins/vite-uniapp-optimizer/src/utils/uniapp/artifact-dependency-graph.test.ts`

预期：产物节点、边、缺失引用和跨分包引用断言全部通过。

### 任务 3：接入 raw/core/final 生命周期和报告输出

**文件：**
- 修改：`plugins/vite-uniapp-optimizer/src/plugin/subpackages-optimization.ts`
- 修改：`plugins/vite-uniapp-optimizer/src/utils/uniapp/optimization-report.ts`
- 修改：`plugins/vite-uniapp-optimizer/src/utils/uniapp/optimization-report.test.ts`
- 修改：`plugins/vite-uniapp-optimizer/src/utils/uniapp/index.ts`

- [ ] **步骤 1：为报告输出补充三阶段失败测试**

测试旧 `graph` 路径继续写 core 图；配置 `graphStages` 后分别写入 `raw`、`core` 和 `final` 文件，并调用 `onGraphStages` 一次。

- [ ] **步骤 2：实现阶段报告路径解析**

布尔值写入插件缓存目录，字符串写入指定文件；当配置的是目录时，使用 `static-dependency-graph.raw.json`、`static-dependency-graph.core.json` 和 `artifact-dependency-graph.final.json` 文件名。

- [ ] **步骤 3：捕获 raw 和 core 快照**

在静态图首次创建后保存 raw；在 `generateBundle` 前完成策略决策后创建 core，并写入模块归属、chunk 和策略决策摘要。

- [ ] **步骤 4：在 closeBundle 后生成 final 快照**

先执行 node_modules 搬迁和 `app.json` overlay，再扫描 `UNI_OUTPUT_DIR`；将 final 图与 raw/core 一起交给报告函数，避免报告反映中间产物状态。

- [ ] **步骤 5：运行报告测试**

运行：`npx vitest run plugins/vite-uniapp-optimizer/src/utils/uniapp/optimization-report.test.ts`

预期：旧报告格式兼容，新三阶段报告文件和统一回调均通过断言。

### 任务 4：补充文档并执行验证

**文件：**
- 修改：`plugins/vite-uniapp-optimizer/README.md`
- 修改：`docs/rules.md`

- [ ] **步骤 1：补充三阶段报告配置说明**

记录阶段含义、默认路径、旧 `reports.graph` 兼容行为和可视化消费字段。

- [ ] **步骤 2：运行插件完整测试**

运行：`npx vitest run plugins/vite-uniapp-optimizer`

预期：插件测试全部通过。

- [ ] **步骤 3：检查变更格式和类型**

运行：`git diff --check` 和项目已有的 TypeScript 校验命令；预期无格式错误和新增类型错误。

- [ ] **步骤 4：执行完整微信构建**

运行：`npm run build:mp-weixin`

预期：构建退出码为 `0`，并在 `dist/build/mp-weixin` 生成最终依赖图（仅在配置启用 `final` 报告时）。
