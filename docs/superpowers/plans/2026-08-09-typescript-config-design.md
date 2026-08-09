# TypeScript 配置完善实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 为工作区和三个 npm 子包建立明确、可继承、可执行的 TypeScript 配置边界。

**架构：** 根 `tsconfig.base.json` 提供共享编译选项；根 `tsconfig.json` 通过 project references 聚合三个子包；每个子包的 `tsconfig.json` 只覆盖自身源码和测试需要的入口。类型检查使用 `tsc --build`，不改变 `tsdown` 的打包职责。

**技术栈：** TypeScript 5.9、Node.js ESM、Vite、Vitest、pnpm workspace。

---

### 任务 1：创建根 TypeScript 配置

**文件：**
- 创建：`tsconfig.base.json`
- 创建：`tsconfig.json`

- [ ] 创建共享配置，统一 `target: ES2022`、`module: ESNext`、`moduleResolution: Bundler`、`strict: true`、Node/Vitest 类型和跳过第三方声明检查。
- [ ] 创建根引用配置，保持根项目 `files: []`，只引用三个发布子包。

### 任务 2：创建子包 TypeScript 配置

**文件：**
- 创建：`packages/wechat-optimizer/tsconfig.json`
- 创建：`packages/wechat-optimizer-inspector/tsconfig.json`
- 创建：`packages/wechat-artifact-analyzer/tsconfig.json`

- [ ] 三个子包继承根共享配置，启用 `composite: true` 和 `emitDeclarationOnly: true`，并只包含各自 `src` 源码。
- [ ] 优化器配置包含 Vue/Vite 源码和 Vitest 测试类型；Inspector 与 Analyzer 配置包含 Node/Vitest 类型。
- [ ] 将每个子包的增量构建信息固定到自身 `node_modules/.cache`，不写入源码目录。

### 任务 3：接入类型检查命令

**文件：**
- 修改：`package.json`

- [ ] 增加 `typecheck`、`typecheck:optimizer`、`typecheck:inspector`、`typecheck:artifact-analyzer` 命令。
- [ ] 保持现有 `build`、`test` 和发布命令不变。

### 任务 4：验证配置边界

**文件：**
- 验证：`tsconfig*.json`
- 验证：`packages/*/tsconfig.json`

- [ ] 运行 `pnpm typecheck`，确认三个项目引用都通过。
- [ ] 运行 `pnpm test` 和 `pnpm build`，确认新增配置不影响现有测试与打包。
- [ ] 运行 `git diff --check`，确认配置和文档无格式问题。
