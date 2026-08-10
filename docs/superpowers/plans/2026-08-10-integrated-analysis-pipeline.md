# 内置双构建分析流水线实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 `superpowers:subagent-driven-development`（推荐）或 `superpowers:executing-plans` 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 将 Inspector 的分析流程收口到 Bridge 内置的受控双构建任务，自动识别项目适配器，分别统计 baseline/optimized 微信包体积，合并依赖图谱与配置决策，并在报告原子发布前锁住所有结果路由。

**架构：** `@zero/wechat-optimizer-core` 定义版本化适配器协议、配置 schema、项目检测、指纹、报告和诊断模型；`@zero/wechat-optimizer-bridge` 实现单项目单任务的分析编排器、子进程隔离、缓存、watch、HTTP 和 WebSocket。Inspector Web 只消费 Bridge 的检查、任务和报告接口，MCP 复用同一 Bridge 协议；配置 mutation 与 Git 决策提交默认关闭并由 revision、预览 token 和用户确认保护。

**技术栈：** TypeScript、Node.js `node:child_process`/`node:http`/`node:fs`、pnpm workspace、Vite、uni-app 微信构建、`miniprogram-ci`、Vitest、Vue 3 TSX、MCP SDK，以及真实消费者项目 `psy-sdk-uni` 的 Node Test、微信产物边界测试与包体积检查脚本。

---

## 执行进度

**更新时间：** 2026-08-10

| 任务 | 状态 | 当前文件进度 |
| --- | --- | --- |
| 任务 0 | 已完成 | Node Test ESLint 覆盖、5 个导入恢复、验证和提交均已完成 |
| 任务 1 | 已完成 | Core 适配器协议、注册优先级、schema、指纹及对应测试已完成；验证通过并已提交 `e32d490` |
| 任务 2 | 已完成 | 适配器注册、预检查、配置生成及测试已完成 |
| 任务 3 | 已完成 | 体积统计、官方/估算降级、报告合并及测试已完成 |
| 任务 4 | 已完成 | 双构建编排、缓存、取消、HTTP/WebSocket 及定向回归已完成 |
| 任务 5-7 | 已完成 | Inspector UI、路由状态、构建设置和预算能力已完成 |
| 任务 8 | 已完成 | MCP Resources/Prompts、只读默认和 mutation/Git 门禁已完成；决策 token 服务端登记已补强 |
| 任务 9 | 部分完成 | 真实消费者迁移、双构建和静态边界验收已完成；正式 Inspector 报告链路受消费者 UI 未安装与 `/inspect` 404 阻塞 |
| 任务 10 | 安全回归完成 | 定向安全回归、旧报告保留、进程树取消、缓存原子发布和类型/构建验证完成；真实 UI 404/失败恢复仍归任务 9 未验收 |

基线证据：`pnpm build`、`pnpm typecheck`、全部包测试和 `pnpm test:workspace-tools` 均通过；任务 0 修复前，workspace-tools 曾因 ESLint 自动将 `node:test` 改为 `vitest` 而失败。

## 任务 0：恢复 Node Test 工作区脚本基线

**文件：**
- 修改：`eslint.config.mjs`。
- 修改：`scripts/consumer-entry.test.mjs`、`link-app.test.mjs`、`pack-local-backup.test.mjs`、`version-packages.test.mjs`、`workspace-package-boundaries.test.mjs`。
- 修改：`docs/superpowers/plans/2026-08-10-integrated-analysis-pipeline.md`。

- [x] **步骤 1：复现基线失败**：运行 `pnpm test:workspace-tools`，确认 5 个测试文件均因 `vitest` 不提供 default export 而失败。
- [x] **步骤 2：定位自动修复根因**：确认 `@antfu/eslint-config` 对测试文件启用了 `test/no-import-node-test`，`eslint --fix-dry-run` 会把 `node:test` 自动改回 `vitest`。
- [x] **步骤 3：为 Node Test 脚本关闭冲突规则**：在 `eslint.config.mjs` 增加仅匹配 `scripts/*.test.mjs` 的覆盖，关闭 `test/no-import-node-test`，不影响各 package 内由 Vitest 执行的测试。
- [x] **步骤 4：恢复 Node Test 导入并验证**：把 5 个脚本恢复为 `import test from 'node:test'`，运行 ESLint 后确认导入保持不变，再运行 `pnpm test:workspace-tools`、`pnpm typecheck` 和 `pnpm -r --if-present test`。
- [x] **步骤 5：提交基线修复**

```bash
git add eslint.config.mjs scripts/*.test.mjs docs/superpowers/plans/2026-08-10-integrated-analysis-pipeline.md
git commit -m "fix: preserve node test workspace scripts (task 0/10)"
```

## 文件与职责锁定

### 创建

- `packages/wechat-optimizer-core/src/adapter.ts`：公开 `ProjectAdapter`、`BuildStage`、`AnalysisPlan`、检测与指纹输入类型。
- `packages/wechat-optimizer-core/src/adapter-registry.ts`：显式适配器、CustomAdapter 和内置适配器的优先级选择。
- `packages/wechat-optimizer-core/src/fingerprint.ts`：配置、依赖、工具链和私钥摘要的输入指纹。
- `packages/wechat-optimizer-core/src/schema.ts`：构建设置、预算、MCP 开关和选项语义 schema。
- `packages/wechat-optimizer-bridge/src/analysis-orchestrator.ts`：八个内部状态、七个 UI 节点、互斥、取消、超时、日志和报告发布；`validate` 作为“检测项目”节点的内部子状态。
- `packages/wechat-optimizer-bridge/src/analysis-cache.ts`：运行目录、manifest、`current.json` 和 fresh/stale/unknown 状态。
- `packages/wechat-optimizer-bridge/src/project-inspection.ts`：预检查、当前产物预览和配置生成。
- `packages/wechat-optimizer-bridge/src/decision-commit.ts`：决策提交预览、一次性 token 和安全暂存。
- `packages/wechat-optimizer-inspector-web/src/pages/InspectView.tsx`：项目检查和配置确认页。
- `packages/wechat-optimizer-inspector-web/src/pages/LoadingView.tsx`：七阶段流水线与日志页面。
- `packages/wechat-optimizer-inspector-web/src/state/analysis.ts`：任务状态、缓存门禁和 WebSocket 事件状态。

### 修改

- `packages/wechat-optimizer-core/src/config.ts`、`project.ts`、`report.ts`、`diagnostics.ts`、`index.ts`：接入协议、schema、指纹和报告模型。
- `packages/wechat-artifact-analyzer/src/artifact-analysis.ts`、`official-tools.ts`、`cli.ts`：统一 `official`/`estimated` 统计结果与降级诊断。
- `packages/wechat-optimizer-bridge/src/server.ts`、`http.ts`、`websocket.ts`、`auth.ts`、`cli.ts`：挂载分析生命周期和授权 API。
- `packages/wechat-optimizer-inspector/src/bridge-client.ts`、`server.ts`、`router.ts`：透传检查、任务、报告和门禁状态。
- `packages/wechat-optimizer-inspector-web/src/App.tsx`、`router.ts`、`state/bridge.ts`、`styles.css`：加入 `/inspect`、`/loading`、结果路由守卫和动效。
- `packages/wechat-optimizer-mcp/src/server.ts`、`resources.ts`、`prompts.ts`、`index.ts`：增加只读/变更工具、Resources、Prompts 和 Bridge 转发。
- `package.json`、`pnpm-workspace.yaml`、`pnpm-lock.yaml`：登记新模块、脚本和测试入口。

### 测试与 fixture

- `packages/wechat-optimizer-core/src/adapter.test.ts`、`schema.test.ts`、`fingerprint.test.ts`：协议、优先级、schema 和指纹测试。
- `packages/wechat-optimizer-bridge/src/analysis-orchestrator.test.ts`、`analysis-cache.test.ts`、`project-inspection.test.ts`、`decision-commit.test.ts`：状态机、缓存、并发、原子发布和 Git 安全测试。
- `packages/wechat-artifact-analyzer/src/official-tools.test.ts`、`artifact-analysis.test.ts`：官方成功、私钥缺失、官方失败回退和脱敏测试。
- `packages/wechat-optimizer-inspector-web/src/pages/*.test.tsx`、`src/state/analysis.test.ts`、`src/router.test.ts`：检查页、Loading、门禁和 reduced-motion 测试。
- `packages/wechat-optimizer-mcp/src/mcp.test.ts`、`resources.test.ts`、`prompts.test.ts`：权限开关、revision、报告门禁和 Prompt 测试。
- `packages/wechat-optimizer-bridge/test/fixtures/`：uni-app Vite、微信原生和失败构建 fixture。
- `/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/scripts/inspector-integration.test.cjs`：真实消费者包名、CLI、配置和双构建报告契约测试。
- `/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/scripts/check-package-size-wechat.test.cjs`、`check-wechat-project-config.test.cjs`：复用现有微信官方口径、项目配置和降级测试。
- `/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/__test__/build/*.test.mjs`：复用现有主包/分包边界和微信产物合法性测试。

## 任务 1：建立适配器协议与配置模型

**文件：**
- 创建：`packages/wechat-optimizer-core/src/adapter.ts`、`adapter-registry.ts`、`schema.ts`、`fingerprint.ts` 及对应测试。
- 修改：`packages/wechat-optimizer-core/src/config.ts`、`project.ts`、`diagnostics.ts`、`index.ts`。

- [x] **步骤 1：编写协议失败测试**：覆盖 `baseline`/`optimized` 缺一不可、`shell: false` 的安全命令结构、显式适配器优先于 CustomAdapter、同置信度候选返回冲突诊断，以及私钥仅保存摘要。
- [x] **步骤 2：运行协议测试确认失败**

```bash
pnpm --filter @zero/wechat-optimizer-core test -- adapter.test.ts schema.test.ts fingerprint.test.ts
```

预期：新测试因类型和注册函数尚未存在而失败。

- [x] **步骤 3：实现最小 Core 协议**：导出 `defineProjectAdapter`，让 `AnalysisPlan` 固定包含两个 `BuildStage`，实现适配器优先级、可序列化构建设置、预算字段和配置选项语义字段（作用、适用项目、默认值、阶段、冲突、副作用、风险、示例）。
- [x] **步骤 4：实现确定性指纹**：按文件内容、适配器版本、命令参数、环境摘要、Node/包管理器/优化器版本和私钥不可逆摘要生成稳定 hash；排除 token、密码、私钥正文、`dist`、缓存和临时目录。
- [x] **步骤 5：运行 Core 测试确认通过**

```bash
pnpm --filter @zero/wechat-optimizer-core test
pnpm --filter @zero/wechat-optimizer-core build
```

- [x] **步骤 6：Commit**

```bash
git add packages/wechat-optimizer-core
git commit -m "feat(core): define analysis adapter protocol"
```

## 任务 2：实现首期项目适配器与预检查

**文件：**
- 创建：`packages/wechat-optimizer-core/src/adapters/uniapp-vite.ts`、`wechat-native.ts`。
- 修改：`packages/wechat-optimizer-core/src/adapter-registry.ts`、`packages/wechat-optimizer-bridge/src/project-inspection.ts`。
- 测试：`packages/wechat-optimizer-bridge/test/fixtures/`、适配器契约测试。

- [ ] **步骤 1：编写 fixture 与失败测试**：分别提供 `vite.config.*` + `@dcloudio/vite-plugin-uni`、`project.config.json` + `app.json`，验证检测依据、置信度、输出目录、包管理器和配置缺失诊断。
- [ ] **步骤 2：运行适配器测试确认失败**

```bash
pnpm --filter @zero/wechat-optimizer-core test -- adapter-contract.test.ts
```

- [ ] **步骤 3：实现 `UniAppViteAdapter`**：解析本地 `uni` 可执行文件，生成 `uni build -p mp-weixin` 的 baseline/optimized 两阶段计划，分别注入 `ZERO_WECHAT_OPTIMIZER=false/true`，不修改父进程环境，产物固定解析到项目根目录内的 `dist/build/mp-weixin`。
- [ ] **步骤 4：实现 `WechatNativeAdapter`**：检测 appid 和 `miniprogramRoot`，要求页面配置两个阶段；缺配置时只返回设置诊断，不创建单阶段正式任务。
- [ ] **步骤 5：实现预检查与配置生成**：扫描所有 `inspector.config.ts/mts/mjs/js`；缺失时仅按结构化选择排他创建 `inspector.config.js`，使用临时文件 + `fsync` + 原子 rename，创建前后重新检查并在并发冲突时返回 `409`；已有配置绝不覆盖。
- [ ] **步骤 6：运行测试并提交**

```bash
pnpm --filter @zero/wechat-optimizer-core test
pnpm --filter @zero/wechat-optimizer-bridge test -- project-inspection.test.ts
git add packages/wechat-optimizer-core packages/wechat-optimizer-bridge/src/project-inspection.ts packages/wechat-optimizer-bridge/src/project-inspection.test.ts packages/wechat-optimizer-bridge/test
git commit -m "feat: detect projects and generate inspector config"
```

## 任务 3：统一微信包体积统计和报告合并

**文件：**
- 修改：`packages/wechat-artifact-analyzer/src/artifact-analysis.ts`、`official-tools.ts`、`cli.ts`、`packages/wechat-optimizer-core/src/report.ts`。
- 测试：`packages/wechat-artifact-analyzer/src/official-tools.test.ts`、`artifact-analysis.test.ts`。

- [ ] **步骤 1：编写失败测试**：覆盖私钥缺失直接估算、官方 CLI 成功标记 `official`、官方失败回退 `estimated` 并保留脱敏原因、appid/项目目录来源、主包/分包/总包比较和图谱覆盖率。
- [ ] **步骤 2：运行产物分析测试确认失败**

```bash
pnpm --filter @zero/wechat-artifact-analyzer test
```

- [ ] **步骤 3：实现统一 Measurement 结果**：从项目根查找固定 `privatekey`，读取 `project.config.json`，优先调用 `miniprogram-ci`，失败时调用内部计算器；结果始终返回 `measurement: 'official' | 'estimated'`、阶段 ID、appid、输出目录和结构化诊断。
- [ ] **步骤 4：实现报告合并与 schema 校验**：合并 before/after JSON、依赖图、策略决策、有效配置来源、适配器、构建环境、指纹、统计口径、降级原因和诊断；仅允许完整合并结果进入发布流程。
- [ ] **步骤 5：运行测试并提交**

```bash
pnpm --filter @zero/wechat-artifact-analyzer test
pnpm --filter @zero/wechat-artifact-analyzer build
git add packages/wechat-artifact-analyzer packages/wechat-optimizer-core/src/report.ts
git commit -m "feat(analyzer): report official and estimated measurements"
```

## 任务 4：实现 Bridge 双构建编排器与可信缓存

**文件：**
- 创建：`packages/wechat-optimizer-bridge/src/analysis-orchestrator.ts`、`analysis-cache.ts`。
- 修改：`packages/wechat-optimizer-bridge/src/server.ts`、`http.ts`、`websocket.ts`、`auth.ts`。
- 测试：`analysis-orchestrator.test.ts`、`analysis-cache.test.ts`。

- [ ] **步骤 1：编写状态机失败测试**：用 fake adapter、fake child process 和 fake analyzer 验证八个内部状态顺序、映射到七个 UI 节点、同项目并发返回已有 task ID、构建失败不替换 `current.json`、取消终止子进程树、超时转为失败、部分图谱发布必须带覆盖率诊断。
- [ ] **步骤 2：运行测试确认失败**

```bash
pnpm --filter @zero/wechat-optimizer-bridge test -- analysis-orchestrator.test.ts analysis-cache.test.ts
```

- [ ] **步骤 3：实现 `AnalysisOrchestrator`**：按 `detect → validate → build:baseline → measure:baseline → build:optimized → measure:optimized → merge:graph → publish` 驱动八个内部状态，其中 `detect` 与 `validate` 共同映射到 UI 的“检测项目”节点；每个阶段使用 `spawn(..., { shell: false })` 和独立环境，限制工作目录/产物目录在项目根目录内，统一记录脱敏日志和退出原因。
- [ ] **步骤 4：实现缓存目录和原子发布**：落盘 `analysis-manifest.json`、`wechat-size.before.json`、`wechat-size.after.json`、`dependency-graph.*.json`、`strategy-decisions.json`、`analysis-report.json`，再用临时文件 + `fsync` 原子替换 `current.json`；失败或取消只保留旧报告，不更新指针。
- [ ] **步骤 5：实现 watch 失效**：监听指纹输入，排除 `dist`、缓存、日志和临时报告；变化只把状态改为 `stale` 并广播事件，不自动触发双构建。Bridge 重启无法证明一致时返回 `unknown`。
- [ ] **步骤 6：运行测试并提交**

```bash
pnpm --filter @zero/wechat-optimizer-bridge test
pnpm --filter @zero/wechat-optimizer-bridge build
git add packages/wechat-optimizer-bridge
git commit -m "feat(bridge): orchestrate controlled analysis runs"
```

## 任务 5：接入 Bridge API、WebSocket 和 CLI

**文件：**
- 修改：`packages/wechat-optimizer-bridge/src/http.ts`、`websocket.ts`、`server.ts`、`cli.ts`。
- 修改：`packages/wechat-optimizer-inspector/src/bridge-client.ts`、`server.ts`、`router.ts`。
- 测试：HTTP、WebSocket、CLI 和客户端集成测试。

- [ ] **步骤 1：编写 API 失败测试**：覆盖 `GET /api/project/inspect`、配置生成、status/run/cancel/report/logs/adapters，要求所有 mutation 校验授权、revision 和保存的计划，不接受页面传入任意命令或环境变量。
- [ ] **步骤 2：实现 HTTP 接口**：返回统一 JSON 错误和诊断；`/api/analysis/report` 只读取已原子发布且满足门禁的报告；日志限制长度并脱敏私钥、token、密码、环境值和项目外绝对路径。
- [ ] **步骤 3：实现 WebSocket 事件**：广播 `analysis.started`、`analysis.stage.changed`、`analysis.log.appended`、`analysis.warning`、`analysis.failed`、`analysis.published`、`analysis.cache.stale` 和 `project.config.generated`；配置事件只发送相对文件名、revision 和重新检测结果。
- [ ] **步骤 4：实现 `wechat-inspector run`**：固定项目根目录和端口，终端输出脱敏授权码与页面地址；不得在 CLI 中预先执行构建。
- [ ] **步骤 5：运行测试并提交**

```bash
pnpm --filter @zero/wechat-optimizer-bridge test
pnpm --filter @zero/wechat-optimizer-inspector test
git add packages/wechat-optimizer-bridge packages/wechat-optimizer-inspector
git commit -m "feat: expose analysis lifecycle through bridge"
```

## 任务 6：实现 Inspector 检查页、Loading 页和结果门禁

**文件：**
- 创建：`packages/wechat-optimizer-inspector-web/src/pages/InspectView.tsx`、`LoadingView.tsx`、`src/state/analysis.ts` 及测试。
- 修改：`packages/wechat-optimizer-inspector-web/src/App.tsx`、`router.ts`、`state/bridge.ts`、各结果页面和 `styles.css`。

- [ ] **步骤 1：编写页面失败测试**：覆盖无报告进入 `/inspect`、运行中进入 `/loading`、fresh 报告解锁原始目标、stale/failed 立即回到 `/inspect`、地址栏不能绕过守卫、结果入口禁用、刷新后状态恢复。
- [ ] **步骤 2：实现路由门禁和状态机**：统一保存原始目标，按 `running`/`fresh`/`stale`/`failed`/`unknown` 决定重定向；授权、检查和构建设置始终可访问。
- [ ] **步骤 3：实现 `/inspect`**：展示项目名、适配器、Bridge 状态、候选依据、当前产物非正式 `preview`/`estimated` 摘要、配置来源、诊断、重新扫描、配置预览和“确认配置并分析”。
- [ ] **步骤 4：实现 `/loading`**：以圆形序号节点和连续水平轨道展示 7 个阶段、耗时、产物目录、统计口径、日志、重试和设置入口；官方统计失败显示 warning，不把 `estimated` 伪装成官方。
- [ ] **步骤 5：实现真实状态动效**：完成路径绿色流光、当前路径蓝色光点、当前节点呼吸光晕、日志扫描光和单向进度；`prefers-reduced-motion` 时关闭动画。
- [ ] **步骤 6：运行 Web 测试并提交**

```bash
pnpm --filter @zero/wechat-optimizer-inspector-web test
pnpm --filter @zero/wechat-optimizer-inspector-web build
git add packages/wechat-optimizer-inspector-web
git commit -m "feat(web): add inspection loading and report gates"
```

## 任务 7：接入项目构建设置与预算 schema

**文件：**
- 修改：`packages/wechat-optimizer-core/src/schema.ts`、`config.ts`、`project.ts`。
- 修改：`packages/wechat-optimizer-inspector-web/src/pages/HomeView.tsx`、`AnalysisView.tsx`、`components/`、`state/bridge.ts`。
- 测试：Core schema、Bridge config API、预算比较和页面表单测试。

- [ ] **步骤 1：编写 schema 失败测试**：验证适配器、两个阶段程序/参数/路径、`analysis.budgets`、`mcp.allowMutations` 和 `mcp.allowGitMutations` 的类型、范围和来源追踪。
- [ ] **步骤 2：实现项目构建设置**：显示自动检测适配器、置信度、依据、baseline/optimized 安全命令预览、微信输出目录、验证配置和恢复默认；只保存可序列化覆盖，不自动写 `package.json`。
- [ ] **步骤 3：实现预算判断**：统一主包、单分包、总包目标、警告阈值和硬限制的比较结果，页面所有体积卡片和图表显示 `official`/`estimated` 口径。
- [ ] **步骤 4：运行测试并提交**

```bash
pnpm --filter @zero/wechat-optimizer-core test
pnpm --filter @zero/wechat-optimizer-inspector-web test
git add packages/wechat-optimizer-core packages/wechat-optimizer-inspector-web
git commit -m "feat: add build settings and package budgets"
```

## 任务 8：实现 MCP Resources、Prompts 和受控 mutation

**文件：**
- 修改：`packages/wechat-optimizer-mcp/src/server.ts`、`resources.ts`、`prompts.ts`、`index.ts`。
- 创建：`packages/wechat-optimizer-mcp/src/resources.test.ts`、`prompts.test.ts`、`decision-commit.test.ts`。
- 修改：`packages/wechat-optimizer-bridge/src/decision-commit.ts`。

- [ ] **步骤 1：编写只读能力失败测试**：验证 7 个 Resource、10 个只读 tool、项目 revision 共享、fresh 报告门禁和静态评估不能声称实际体积收益。
- [ ] **步骤 2：实现 Bridge 复用层**：MCP 只转发当前项目 Bridge，不自行检测项目、执行构建、读另一套报告或修改配置；默认只注册只读能力。
- [ ] **步骤 3：实现 mutation 开关**：仅当有效配置开启 `mcp.allowMutations` 时注册配置生成、patch、run、cancel；Git 能力额外要求 `mcp.allowGitMutations`。
- [ ] **步骤 4：实现决策提交预览与 commit**：正式双构建成功且报告 fresh 后才允许生成预览；预览绑定 report ID、revision、文件摘要和一次性 token，展示精确文件列表、diff、预算结论、测量口径和 trailers；commit 只暂存工具本次创建/更新的配置文件，并标记为 destructive。
- [ ] **步骤 5：实现 4 个 Prompts**：项目检查、配置修复、按预算优化、决策历史；每个 Prompt 要求说明选项作用、风险、冲突和验证方式，并要求用户确认后才能 mutation。
- [ ] **步骤 6：运行测试并提交**

```bash
pnpm --filter @zero/wechat-optimizer-mcp test
pnpm --filter @zero/wechat-optimizer-mcp build
pnpm test:workspace-tools
git add packages/wechat-optimizer-mcp packages/wechat-optimizer-bridge/src/decision-commit.ts
git commit -m "feat(mcp): add gated analysis and decision tools"
```

## 任务 9：使用心理小程序完成真实消费者验收

**文件：**
- 修改：`/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/vite.config.mts`。
- 修改：`/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/inspector.config.ts`。
- 修改：`/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/package.json`、`pnpm-lock.yaml`。
- 创建：`/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/scripts/inspector-integration.test.cjs`。
- 复用测试：`scripts/check-package-size-wechat.test.cjs`、`scripts/check-wechat-project-config.test.cjs`、`__test__/build/main-package-subpackage-boundary.test.mjs`、`__test__/build/app-json-window-validity.test.mjs`。

- [ ] **步骤 1：记录并保护消费者现有修改**：在心理小程序仓库运行状态与差异检查，确认 `inspector.config.ts` 中新增的图谱/决策报告配置和 `vite.config.mts` 中显式启用逻辑属于本次集成上下文；后续不得用 checkout、reset 或覆盖写入丢失这些修改。

```bash
cd /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni
git status --short --branch
git diff -- inspector.config.ts vite.config.mts
```

预期：只读取并记录现有差异，不修改工作区。

- [ ] **步骤 2：编写迁移契约失败测试**：新增 `scripts/inspector-integration.test.cjs`，读取 `vite.config.mts`、`inspector.config.ts` 和 `package.json`，断言使用 `@zero/wechat-optimizer`、`@zero/wechat-optimizer-core`、`ZERO_WECHAT_OPTIMIZER` 和 `wechat-inspector`，并断言不再出现旧发布包名、旧 CLI 或旧环境变量；保留 `@dcloudio/vite-plugin-uni` 与 `utils/uniapp` 等真实框架术语。

```js
test('心理小程序使用 WeChat Inspector 发布契约', () => {
  assert.match(viteConfig, /@zero\/wechat-optimizer/)
  assert.match(inspectorConfig, /@zero\/wechat-optimizer-core/)
  assert.match(viteConfig, /ZERO_WECHAT_OPTIMIZER/)
  assert.equal(packageJson.scripts['inspect:optimizer'], 'npx --no-install wechat-inspector run')
  assert.doesNotMatch(`${viteConfig}\n${inspectorConfig}`, /@zero\/uniapp-optimizer/)
  assert.doesNotMatch(JSON.stringify(packageJson.scripts), /zero-uni-inspect|ZERO_UNIAPP_OPTIMIZER/)
})
```

- [ ] **步骤 3：运行迁移契约确认失败**

```bash
cd /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni
node --test scripts/inspector-integration.test.cjs
```

预期：因当前仍使用旧包名、旧 CLI 和旧环境变量而失败。

- [ ] **步骤 4：迁移心理小程序配置**：将 `vite.config.mts` 和 `inspector.config.ts` 的发布包导入更新为 `@zero/wechat-optimizer*`，将启停变量更新为 `ZERO_WECHAT_OPTIMIZER`，把 `inspect:optimizer` 更新为 `npx --no-install wechat-inspector run`；删除已被 Bridge 双构建替代的 before/after/analyze 串联脚本，保留 `build:mp-weixin:pure`、微信体积检查和业务测试入口。

- [ ] **步骤 5：链接本地工作区包**：先构建工具仓库，再通过受控链接脚本链接 optimizer、core、bridge 和 inspector；artifact analyzer 由 Bridge 的工作区依赖解析，不在消费者根目录创建独立链接。链接脚本只管理自身创建的链接，不替换消费者已有目录。

```bash
cd /Users/zerotower/Desktop/xiaoe-code/心理行业工程/packages/uniapp-opmization
pnpm build
pnpm link:app -- --app-dir /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni --package @zero/wechat-optimizer
pnpm link:app -- --app-dir /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni --package @zero/wechat-optimizer-core
pnpm link:app -- --app-dir /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni --package @zero/wechat-optimizer-bridge
pnpm link:app -- --app-dir /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni --package @zero/wechat-optimizer-inspector
```

- [ ] **步骤 6：运行心理小程序静态测试**：先验证迁移契约、微信项目配置和现有包体积计算，不依赖真实私钥或网络。

```bash
cd /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni
node --test scripts/inspector-integration.test.cjs scripts/check-package-size-wechat.test.cjs scripts/check-wechat-project-config.test.cjs
pnpm test:components
pnpm test:pay-flow
```

预期：迁移契约通过；微信 CI 不可用场景按现有测试标记为环境降级，而不是伪造官方成功。

- [ ] **步骤 7：运行 baseline 与 optimized 真实构建**：使用同一个 `build:mp-weixin:pure` 入口和两个独立子进程环境，构建后立即复制阶段产物摘要，避免第二次构建覆盖第一次结果。

```bash
cd /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni
ZERO_WECHAT_OPTIMIZER=false pnpm build:mp-weixin:pure
node --test __test__/build/main-package-subpackage-boundary.test.mjs __test__/build/app-json-window-validity.test.mjs
ZERO_WECHAT_OPTIMIZER=true pnpm build:mp-weixin:pure
node --test __test__/build/main-package-subpackage-boundary.test.mjs __test__/build/app-json-window-validity.test.mjs
```

预期：两次构建退出码均为 0；优化构建不破坏主包/分包同步依赖边界和 `app.json.window` 合法性。

- [ ] **步骤 8：运行 Inspector 正式双构建验收**：从心理小程序根目录启动 `wechat-inspector`，通过 `/inspect` 确认自动识别 `UniAppViteAdapter`、appid `wx4d356f6b38a0fa42` 和输出目录 `dist/build/mp-weixin`；启动分析后验证 `/loading` 七阶段顺序、before/after 报告、measurement 口径、图谱覆盖率和 fresh 门禁。

```bash
cd /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni
pnpm exec wechat-inspector run --project-root . --host 127.0.0.1 --port 4173
```

预期：报告生成前结果路由不可进入；正式任务成功后 `node_modules/.cache/zero-wechat-optimizer/current.json` 指向同一 task 的完整报告。缺少固定文件 `privatekey` 时显示 `estimated` 与配置引导；存在有效私钥时显示 `official`。

- [ ] **步骤 9：验证失效和失败恢复**：修改一个参与指纹的源码文件后确认状态变为 `stale` 且不自动构建；触发一次可控失败构建后确认旧报告文件保留但结果路由重新锁定，再恢复文件并重新分析得到 fresh 报告。

- [ ] **步骤 10：提交消费者迁移**：只暂存包名、CLI、环境变量、构建脚本和集成测试相关文件，不暂存业务无关修改、构建产物、缓存、私钥或本地链接状态。

```bash
cd /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni
git add vite.config.mts inspector.config.ts package.json pnpm-lock.yaml scripts/inspector-integration.test.cjs
git diff --cached --check
git commit -m "test: validate wechat inspector with psychology app"
```

### 任务 9 验收记录（2026-08-10）

- [x] 只读记录消费者 `git status --short --branch` 与 `git diff -- inspector.config.ts vite.config.mts`；保留原有配置修改，未执行 `reset` 或 `checkout`。
- [x] 迁移契约先失败后通过：消费者改用 `@zero/wechat-optimizer*`、`ZERO_WECHAT_OPTIMIZER` 和 `wechat-inspector`，保留 `@dcloudio/vite-plugin-uni`、`uni-app` 与工具仓库 `utils/uniapp` 边界术语。
- [x] 工具仓库构建成功；四个消费者链接均指向 `packages/uniapp-opmization/.worktrees/integrated-analysis-pipeline`，未链接独立 artifact analyzer。
- [x] 消费者静态迁移、包体积、项目配置和构建边界测试运行；迁移契约通过，边界测试 baseline/optimized 均 2/2 通过。
- [x] `ZERO_WECHAT_OPTIMIZER=false pnpm build:mp-weixin:pure` 与 `ZERO_WECHAT_OPTIMIZER=true pnpm build:mp-weixin:pure` 均退出 0；optimized 日志记录 `moved=126`、`relocated=5`。
- [ ] 正式 Inspector 报告验收未完成：Bridge 可启动并生成一次性授权码，但消费者未安装 Inspector Web UI，`/inspect` 探测返回 404；未伪造 fresh、报告、私钥或官方 CI 结果。
- [ ] 失效/失败恢复场景未执行，留待 Inspector Web UI 可用后验收。
- [x] 消费者变更已独立提交：`d9ace0d`、`933a186`；工具仓库仅更新本计划报告。

测试限制：复用的微信包体积测试有 1 项因当前微信 CI 环境未返回预期降级告警失败，项目配置测试有 1 项因既有 `setting.postcss` 值失败；`test:pay-flow` 有 3 项 URL 前缀回归，`test:components` 有 2 项既有组件回归。本次未修改这些业务无关文件。

## 任务 10：补齐安全边界、fixture 和端到端验收

**文件：**
- 修改：`packages/wechat-optimizer-bridge/src/*.ts`、`packages/wechat-optimizer-core/src/*.ts`、README 和 API 文档。
- 创建：`packages/wechat-optimizer-bridge/src/security.test.ts`、`packages/wechat-optimizer-bridge/src/e2e-analysis.test.ts`、`test/fixtures/`。

- [x] **步骤 1：编写安全回归测试**：验证单项目单任务互斥、项目根路径约束、`shell: false`、Unix 进程组取消、日志脱敏、未知字段/任意源码/项目外路径拒绝、旧报告不解除门禁、MCP 默认只读。
- [x] **步骤 2：编写端到端 fixture 测试**：从检测开始执行两阶段 fake 构建，生成 before/after 体积 JSON、图谱、manifest 和完整报告，并验证缓存指针及状态事件。
- [x] **步骤 3：实现失败保留旧报告**：构建、检测、配置校验或 schema 合并失败时保持旧 `current.json` 和旧 run，任务标记 `failed`，不发布部分报告。
- [x] **步骤 4：运行定向最终验收**

```bash
pnpm lint
pnpm typecheck
pnpm build
pnpm -r --if-present test
pnpm test:workspace-tools
git diff --check
```

预期：所有命令退出码为 0；报告的体积口径、图谱覆盖率和失败诊断与来源一致。

- [x] **步骤 5：Commit**

```bash
git add packages docs README.md package.json pnpm-lock.yaml tsconfig*.json
git commit -m "test: verify integrated analysis pipeline"
```

## 实现顺序与提交边界

按以下顺序执行，避免 UI 或 MCP 先于协议稳定：

1. 任务 1：Core 协议、schema、指纹。
2. 任务 2：首期适配器和 `/inspect` 数据源。
3. 任务 3：体积统计和报告 schema。
4. 任务 4：Bridge 编排器、缓存和 watch。
5. 任务 5：HTTP、WebSocket、CLI 和客户端。
6. 任务 6：Inspector 页面、Loading 和结果门禁。
7. 任务 7：构建设置与预算。
8. 任务 8：MCP 和 Git 决策提交。
9. 任务 9：心理小程序真实消费者验收。
10. 任务 10：安全、端到端和最终验收。

每个任务完成后单独提交；提交前只暂存该任务列出的文件。不得暂存 `.superpowers/` 运行产物、用户已有修改、私钥、token 或完整环境变量。

## 验收映射

- 规格 1/2/3/4/5：任务 1-3。
- 规格 6/8/12：任务 4、9、10。
- 规格 7：任务 3、6、7、9。
- 规格 9/10：任务 6、7。
- 规格 11：任务 5、8。
- 规格 13/14：任务 9、10。
