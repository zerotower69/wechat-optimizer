# Source Mapping and Local Bridge 实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 `superpowers:subagent-driven-development`（推荐）或 `superpowers:executing-plans` 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 在不阻塞 `psy-sdk-uni` 持续施工的前提下，将优化配置、源码映射、项目元数据、在线 Inspector、Bridge 和 MCP 能力拆分为可独立发布、可回退的本地/线上工具链。

**架构：** 新增 `@zero/wechat-optimizer-core` 作为纯能力层，复用现有 Optimizer options 名称并负责配置、报告、路径安全、源码映射和项目元数据。`@zero/wechat-optimizer-bridge` 负责本地 HTTP + WebSocket、授权和编辑器打开；Inspector 作为线上 UI 客户端；MCP 作为独立适配器，默认直接调用 Core。`@zero/wechat-optimizer` 在 `vite.config.*` 中只接受 `enabled` 和相对根目录的 `configFile`，新能力默认关闭。

**技术栈：** TypeScript、Node.js `node:http`、WebSocket 服务端库（Bridge 选定后锁定实现）、现有 Vite/uni-app、Vitest、`@modelcontextprotocol/sdk`、Chart.js、pnpm workspace。

---

## 文件与职责锁定

### 创建

- `packages/wechat-optimizer-core/package.json`：Core 包元数据、exports、构建脚本。
- `packages/wechat-optimizer-core/tsconfig.json`：Core TypeScript 配置。
- `packages/wechat-optimizer-core/src/config.ts`：配置文件发现、动态加载、校验、脱敏和来源追踪。
- `packages/wechat-optimizer-core/src/project.ts`：主包、分包、`package.json`、包管理器和 `pages.json` 解析。
- `packages/wechat-optimizer-core/src/report.ts`：报告路径、阶段模型、摘要和体积对比。
- `packages/wechat-optimizer-core/src/source.ts`：节点源码映射、白名单、源码读取和编辑器命令。
- `packages/wechat-optimizer-core/src/diagnostics.ts`：统一诊断模型、去重和过滤。
- `packages/wechat-optimizer-core/src/index.ts`：Core 公共 API。
- `packages/wechat-optimizer-core/src/*.test.ts`：Core 单元测试。
- `packages/wechat-optimizer-bridge/package.json`：Bridge 包元数据和 `wechat-inspector` CLI。
- `packages/wechat-optimizer-bridge/tsconfig.json`：Bridge TypeScript 配置。
- `packages/wechat-optimizer-bridge/src/auth.ts`：授权码、Token、会话和撤销。
- `packages/wechat-optimizer-bridge/src/http.ts`：健康、项目、报告、源码、配置和诊断 HTTP API。
- `packages/wechat-optimizer-bridge/src/websocket.ts`：握手、请求响应、心跳、重连事件和报告变更事件。
- `packages/wechat-optimizer-bridge/src/server.ts`：HTTP/WS 服务生命周期、Origin/CORS 和 Core 装配。
- `packages/wechat-optimizer-bridge/src/cli.ts`：`wechat-inspector run` 参数解析和终端授权码输出。
- `packages/wechat-optimizer-bridge/src/*.test.ts`：Bridge API、授权和 WebSocket 集成测试。
- `packages/wechat-optimizer-mcp/package.json`：独立 MCP 包元数据和 CLI。
- `packages/wechat-optimizer-mcp/tsconfig.json`：MCP TypeScript 配置。
- `packages/wechat-optimizer-mcp/src/server.ts`：现有 MCP 工具迁移和新工具注册。
- `packages/wechat-optimizer-mcp/src/resources.ts`：报告、项目、配置、诊断和包 Resource。
- `packages/wechat-optimizer-mcp/src/prompts.ts`：扩展 `diagnose_subpackage_optimization`。
- `packages/wechat-optimizer-mcp/src/cli.ts`：默认直接调用 Core 的 stdio MCP CLI。
- `packages/wechat-optimizer-mcp/src/*.test.ts`：MCP 工具、Resource、Prompt 和标注测试。
- `packages/wechat-optimizer-inspector/src/bridge-client.ts`：在线 UI 的 HTTP/WS Bridge 客户端、Token 和自动重连。
- `packages/wechat-optimizer-inspector/src/router.ts`：`/`、`/analysis`、`/error` 路由和连接状态跳转。
- `packages/wechat-optimizer-inspector/src/home.ts`：主页统计总览渲染。
- `packages/wechat-optimizer-inspector/src/analysis.ts`：图谱分析页和按需数据加载。
- `packages/wechat-optimizer-inspector/src/error.ts`：结构化连接错误页、重试和诊断复制。
- `packages/wechat-optimizer-inspector/src/router.test.ts`：路由跳转和错误状态测试。
- `packages/wechat-optimizer-inspector/src/source-modal.ts`：源码查看弹窗、授权引导和编辑器打开交互。
- `packages/wechat-optimizer-inspector/src/remote-app.ts`：线上 UI 初始化、地址连接、能力降级和实时刷新。
- `packages/wechat-optimizer-inspector/src/*.test.ts`：客户端协议和 UI 状态单测。
- `docs/superpowers/specs/2026-08-09-source-mapping-bridge-design.md`：已确认设计规格，作为实现依据。
- `packages/wechat-optimizer-core/README.md`：Core API 和安全边界。
- `packages/wechat-optimizer-bridge/README.md`：Bridge 启动、授权、HTTP/WS API 和线上 UI 连接。
- `packages/wechat-optimizer-mcp/README.md`：MCP 工具、Resource、Prompt 和本地使用。
- `packages/wechat-optimizer-inspector/README.md`：线上 UI、Bridge 地址配置和离线降级。

### 修改

- `pnpm-workspace.yaml`：纳入新包路径。
- `package.json`：增加 Core、Bridge、MCP 构建/测试/typecheck/pack 命令。
- `tsconfig.base.json`：统一新包编译边界。
- `packages/wechat-optimizer/src/index.ts`：读取插件级 `enabled/configFile`，从 Core 加载 `inspector.config.*`；拒绝旧业务 options 直传。
- `packages/wechat-optimizer/src/type.d.ts`：导出插件级控制类型，复用已有 `OptimizerOptions`。
- `packages/wechat-optimizer/src/public-api.test.ts`：测试新入口、严格 options 拒绝和默认关闭行为。
- `packages/wechat-optimizer-inspector/src/report.ts`：改为复用 Core 报告模型。
- `packages/wechat-optimizer-inspector/src/mcp.ts`：移除 MCP 运行时，保留迁移兼容导出或明确迁移提示。
- `packages/wechat-optimizer-inspector/src/server.ts`：保留静态 HTML 兼容命令，不再承担本地源码 Bridge。
- `packages/wechat-optimizer-inspector/src/cli.ts`：保留 `wechat-inspector-legacy run` 兼容路径并提示新 Bridge/UI 方案。
- `packages/wechat-optimizer-inspector/src/index.ts`：导出线上 UI 与 Bridge Client 所需公共类型。
- `packages/wechat-optimizer-inspector/src/visualize.ts`：节点详情增加源码入口、包版本和授权状态，不在 UI 直接读取文件。
- `scripts/link-app.mjs`：支持链接新包但不覆盖小程序现有业务配置。
- `scripts/unlink-app.mjs`：支持恢复包管理器安装状态。
- `README.md`：增加非阻塞迁移和本地 tarball 回退说明。

---

### 任务 1：锁定 workspace 包边界

**文件：**
- 创建：`packages/wechat-optimizer-core/package.json`
- 创建：`packages/wechat-optimizer-core/tsconfig.json`
- 创建：`packages/wechat-optimizer-core/src/index.ts`
- 创建：`packages/wechat-optimizer-core/src/index.test.ts`
- 创建：`packages/wechat-optimizer-bridge/package.json`
- 创建：`packages/wechat-optimizer-bridge/tsconfig.json`
- 创建：`packages/wechat-optimizer-mcp/package.json`
- 创建：`packages/wechat-optimizer-mcp/tsconfig.json`
- 修改：`pnpm-workspace.yaml`
- 修改：`package.json`

- [ ] **步骤 1：先写 workspace 契约测试**

```js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

test('workspace declares core, bridge, and mcp packages', () => {
  for (const packageName of [
    'packages/wechat-optimizer-core/package.json',
    'packages/wechat-optimizer-bridge/package.json',
    'packages/wechat-optimizer-mcp/package.json',
  ]) {
    assert.equal(fs.existsSync(packageName), true, packageName)
  }
})
```

- [ ] **步骤 2：运行测试确认失败**

运行：`node --test scripts/workspace-package-boundaries.test.mjs`

预期：FAIL，提示新包 manifest 不存在。

- [ ] **步骤 3：创建最小包 manifest 和 workspace 脚本**

所有新包统一使用：

```json
{
  "type": "module",
  "license": "MIT",
  "author": { "name": "zerotower", "email": "zerotower@163.com" },
  "scripts": { "build": "tsdown", "test": "vitest run" }
}
```

包名分别为 `@zero/wechat-optimizer-core`、`@zero/wechat-optimizer-bridge`、`@zero/wechat-optimizer-mcp`，并将 `packages/*` 保持为唯一 workspace pattern。

- [ ] **步骤 4：运行测试确认通过**

运行：`node --test scripts/workspace-package-boundaries.test.mjs`

预期：PASS。

- [ ] **步骤 5：Commit**

```bash
git add pnpm-workspace.yaml package.json packages/wechat-optimizer-core packages/wechat-optimizer-bridge packages/wechat-optimizer-mcp scripts/workspace-package-boundaries.test.mjs
git commit -m "chore: establish optimizer package boundaries"
```

### 任务 2：实现 Core 配置加载与严格插件控制

**文件：**
- 创建：`packages/wechat-optimizer-core/src/config.ts`
- 创建：`packages/wechat-optimizer-core/src/config.test.ts`
- 修改：`packages/wechat-optimizer-core/src/index.ts`
- 修改：`packages/wechat-optimizer/src/type.d.ts`
- 修改：`packages/wechat-optimizer/src/index.ts`
- 修改：`packages/wechat-optimizer/src/public-api.test.ts`

- [ ] **步骤 1：编写失败测试**

```ts
it('loads inspector.config and preserves existing optimizer option names', async () => {
  const loaded = await loadInspectorConfig({ root: fixtureRoot })
  expect(loaded.config.optimizer.dependencies.strategy).toHaveLength(1)
  expect(loaded.config.optimizer.mainPackage.dependencies).toEqual(['@scope/shared'])
})

it('keeps optimizer business options as a compatibility fallback', () => {
  expect(createOptimizationControl({ dependencies: {} } as never).usesLegacyOptions).toBe(true)
})

it('does not execute optimization when enabled is false', () => {
  expect(createOptimizationControl({ enabled: false }).enabled).toBe(false)
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`pnpm --filter @zero/wechat-optimizer-core test -- config.test.ts && pnpm --filter @zero/wechat-optimizer test -- public-api.test.ts`

预期：FAIL，缺少配置加载器和严格控制逻辑。

- [ ] **步骤 3：实现配置加载器**

实现 `loadInspectorConfig(root, configFile?)`：

1. 按约定后缀查找单一配置文件。
2. 对相对 `configFile` 使用项目根目录解析。
3. 使用本地动态加载执行 `defineInspectorConfig()`。
4. 返回最终配置、来源字段、脱敏快照和诊断。
5. 多配置文件和非法配置抛出结构化错误。

- [ ] **步骤 4：实现插件控制参数**

`Optimization()` 新增以下控制参数：

```ts
interface OptimizationControlOptions {
  enabled?: boolean
  configFile?: string
}
```

默认 `enabled: false`。启用后将 `config.optimizer` 转换为现有 `OptimizerOptions`，不改变已有字段名；当调用方仍传入既有业务字段时，保留为兼容回退，且配置文件优先。

- [ ] **步骤 5：运行测试确认通过**

运行：`pnpm --filter @zero/wechat-optimizer-core test -- config.test.ts && pnpm --filter @zero/wechat-optimizer test -- public-api.test.ts && pnpm typecheck:optimizer`

预期：相关测试 PASS，类型检查 PASS。

- [ ] **步骤 6：Commit**

```bash
git add packages/wechat-optimizer-core/src/config.ts packages/wechat-optimizer-core/src/config.test.ts packages/wechat-optimizer/src/type.d.ts packages/wechat-optimizer/src/index.ts packages/wechat-optimizer/src/public-api.test.ts
git commit -m "feat: load optimizer options from inspector config"
```

### 任务 3：抽取 Core 项目、报告和诊断模型

**文件：**
- 创建：`packages/wechat-optimizer-core/src/project.ts`
- 创建：`packages/wechat-optimizer-core/src/report.ts`
- 创建：`packages/wechat-optimizer-core/src/diagnostics.ts`
- 创建：`packages/wechat-optimizer-core/src/project.test.ts`
- 创建：`packages/wechat-optimizer-core/src/report.test.ts`
- 创建：`packages/wechat-optimizer-core/src/diagnostics.test.ts`
- 修改：`packages/wechat-optimizer-inspector/src/report.ts`
- 修改：`packages/wechat-optimizer-inspector/src/report.test.ts`

- [ ] **步骤 1：先写 metadata、report、diagnostics 失败测试**

```ts
it('reads main and subpackage package manifests without absolute paths', () => {
  const manifest = readProjectManifest(fixtureRoot)
  expect(manifest.packages.main.version).toBe('1.0.0')
  expect(manifest.packages.subpackages[0].packageJson).toBe('pages-client/package.json')
  expect(JSON.stringify(manifest)).not.toContain(fixtureRoot)
})

it('normalizes before, plan, and after reports into one stage model', () => {
  const report = loadProjectReports(fixtureRoot)
  expect(report.stages.after.summary.nodes).toBe(2)
})

it('keeps unresolved virtual modules as warnings', () => {
  const diagnostics = createDiagnostics([{ kind: 'virtual-module', moduleId: 'uniComponent://x' }])
  expect(diagnostics[0].level).toBe('warning')
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`pnpm --filter @zero/wechat-optimizer-core test -- project.test.ts report.test.ts diagnostics.test.ts`

预期：FAIL，Core 尚未提供项目、报告和诊断服务。

- [ ] **步骤 3：实现项目元数据服务**

读取 `package.json`、分包 `package.json`、`pages.json`、锁文件和包管理器，返回相对路径、版本和报告可用阶段；读取失败以字段级 warning 表达。

- [ ] **步骤 4：实现报告和摘要服务**

复用 Inspector 现有 `VisualizationStage`、`PackageSizeComparison` 和阶段文件名，迁移 `loadOptimizerReports`、summary、wechat size 对比，避免第二套图模型。

- [ ] **步骤 5：实现统一诊断服务**

固定 `kind`、`level`、稳定 `id`、上下文和 suggestion 字段；实现过滤和去重，保证 `undefined`、虚拟模块回溯失败不升级为 error。

- [ ] **步骤 6：让 Inspector report 复用 Core**

保留现有导出兼容层，测试现有 `visualize.test.ts`、`report.test.ts` 全部继续通过。

- [ ] **步骤 7：运行测试确认通过**

运行：`pnpm --filter @zero/wechat-optimizer-core test && pnpm --filter @zero/wechat-optimizer-inspector test -- report.test.ts && pnpm typecheck`

预期：所有 Core/report 测试 PASS，类型检查 PASS。

- [ ] **步骤 8：Commit**

```bash
git add packages/wechat-optimizer-core packages/wechat-optimizer-inspector/src/report.ts packages/wechat-optimizer-inspector/src/report.test.ts
git commit -m "refactor: centralize project report and diagnostics core"
```

### 任务 4：实现 Core 源码映射与项目安全边界

**文件：**
- 创建：`packages/wechat-optimizer-core/src/source.ts`
- 创建：`packages/wechat-optimizer-core/src/source.test.ts`
- 修改：`packages/wechat-optimizer-core/src/index.ts`
- 修改：`packages/wechat-optimizer-inspector/src/module-index.ts`
- 修改：`packages/wechat-optimizer-inspector/src/module-index.test.ts`

- [ ] **步骤 1：编写失败测试**

```ts
it('maps a graph node to a relative source file and package version', () => {
  const result = resolveSourceLocation({ nodeId: 'node_modules/@scope/ui/index.js' })
  expect(result).toMatchObject({ resolved: true, location: { path: 'node_modules/@scope/ui/index.js' } })
  expect(result.package?.version).toBe('1.2.0')
})

it('rejects paths outside the authorized project root', () => {
  expect(() => assertAllowedSourcePath('/tmp/secret.txt')).toThrow(/outside/i)
})

it('reads a bounded line range', () => {
  const result = readSourceFile({ path: 'src/index.ts', startLine: 2, endLine: 4 })
  expect(result.selectedRange).toEqual({ startLine: 2, endLine: 4 })
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`pnpm --filter @zero/wechat-optimizer-core test -- source.test.ts`

预期：FAIL，缺少映射、白名单和读取能力。

- [ ] **步骤 3：实现节点解析**

支持普通源码、SFC query、`uniComponent://` 回溯和构建产物未解析结果；返回 `resolved: false` 与 reason，不返回绝对路径。

- [ ] **步骤 4：实现白名单和大小限制**

实现 `source.allowRead` 匹配、根目录 realpath 校验、扩展名限制和最大文件大小 `413` 对应错误。

- [ ] **步骤 5：实现编辑器命令生成**

生成 VS Code `--goto file:line:column` 参数和系统默认打开参数，命令只由 Core 生成，Bridge 不接受任意 shell 字符串。

- [ ] **步骤 6：运行测试确认通过**

运行：`pnpm --filter @zero/wechat-optimizer-core test -- source.test.ts && pnpm --filter @zero/wechat-optimizer-inspector test -- module-index.test.ts && pnpm typecheck`

预期：PASS。

- [ ] **步骤 7：Commit**

```bash
git add packages/wechat-optimizer-core/src/source.ts packages/wechat-optimizer-core/src/source.test.ts packages/wechat-optimizer-inspector/src/module-index.ts packages/wechat-optimizer-inspector/src/module-index.test.ts
git commit -m "feat: add secure source location mapping"
```

### 任务 5：实现 Bridge 授权、HTTP API 和 CORS

**文件：**
- 创建：`packages/wechat-optimizer-bridge/src/auth.ts`
- 创建：`packages/wechat-optimizer-bridge/src/http.ts`
- 创建：`packages/wechat-optimizer-bridge/src/server.ts`
- 创建：`packages/wechat-optimizer-bridge/src/auth.test.ts`
- 创建：`packages/wechat-optimizer-bridge/src/http.test.ts`
- 创建：`packages/wechat-optimizer-bridge/src/server.test.ts`

- [ ] **步骤 1：编写授权和 API 失败测试**

```ts
it('requires a one-time authorization code before source access', async () => {
  const request = await client.post('/api/authorization/request')
  expect(request.body.status).toBe('pending')
  expect(await client.get('/api/source/read?path=src/index.ts')).toHaveStatus(401)
})

it('returns a sanitized manifest with relative paths', async () => {
  const response = await authorizedClient.get('/api/project/manifest')
  expect(response.body.project.root).not.toContain(fixtureRoot)
  expect(response.body.packages.main.version).toBe('1.0.0')
})

it('rejects a non-whitelisted Origin', async () => {
  const response = await fetch(`${baseUrl}/api/health`, { headers: { Origin: 'https://evil.example' } })
  expect(response.status).toBe(403)
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`pnpm --filter @zero/wechat-optimizer-bridge test -- auth.test.ts http.test.ts server.test.ts`

预期：FAIL，Bridge 包和 HTTP API 尚未实现。

- [ ] **步骤 3：实现授权码和 Token 会话**

授权码有效期 5 分钟、单次使用、错误次数限制；Token 默认 30 分钟，仅存内存，绑定项目根目录和 UI Origin，支持 status/request/confirm/revoke。

- [ ] **步骤 4：实现 HTTP API 路由**

实现 `/api/health`、`/api/project/manifest`、`/api/project/package`、`/api/config`、`/api/report/stage/:stage`、`/api/report/summary`、`/api/report/decisions`、`/api/diagnostics`、`/api/source/resolve`、`/api/source/read`、`/api/source/open` 和授权路由。

- [ ] **步骤 5：实现 Bearer、CORS 和 Origin 校验**

HTTP 使用 `Authorization: Bearer`；`allowedOrigins` 命中才返回 CORS；未认证只能读取不敏感健康状态，源码和配置详情需要授权。

- [ ] **步骤 6：运行测试确认通过**

运行：`pnpm --filter @zero/wechat-optimizer-bridge test && pnpm typecheck`

预期：Bridge 测试 PASS，类型检查 PASS。

- [ ] **步骤 7：Commit**

```bash
git add packages/wechat-optimizer-bridge
git commit -m "feat: add authorized optimizer bridge http api"
```

### 任务 6：实现 Bridge WebSocket、心跳和实时事件

**文件：**
- 创建：`packages/wechat-optimizer-bridge/src/websocket.ts`
- 创建：`packages/wechat-optimizer-bridge/src/websocket.test.ts`
- 修改：`packages/wechat-optimizer-bridge/src/server.ts`
- 修改：`packages/wechat-optimizer-bridge/src/server.test.ts`

- [ ] **步骤 1：编写失败测试**

```ts
it('authenticates with hello and responds to application heartbeat', async () => {
  const socket = await connect('/source')
  socket.send(JSON.stringify({ type: 'hello', protocolVersion: '1', token, client: 'inspector-ui' }))
  expect(await nextMessage(socket)).toMatchObject({ type: 'ready', authorized: true })
  socket.send(JSON.stringify({ type: 'ping', timestamp: 100 }))
  expect(await nextMessage(socket)).toMatchObject({ type: 'pong', timestamp: 100 })
})

it('closes an inactive socket after configured timeout', async () => {
  const socket = await connect('/source', { heartbeat: { interval: 10, timeout: 30 } })
  await expectSocketClose(socket, 4001)
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`pnpm --filter @zero/wechat-optimizer-bridge test -- websocket.test.ts`

预期：FAIL，缺少 WS 握手和心跳实现。

- [ ] **步骤 3：实现 hello/ready 和请求响应**

首帧携带 Token；认证前只允许 `hello`、`ping`；认证后支持 `source.read`、`source.resolve`、`source.open`，所有响应携带 `requestId`。

- [ ] **步骤 4：实现 heartbeat**

默认 `interval: 15000`、`timeout: 45000`，配置可覆盖；服务端返回 `pong`，超时关闭码使用 `4001`。

- [ ] **步骤 5：实现事件监听**

监听报告缓存、配置、`package.json`、`pages.json` 和分包 manifest，推送 `authorization.changed`、`report.updated`、`config.updated`、`source.changed`，事件只包含变更摘要。

- [ ] **步骤 6：运行测试确认通过**

运行：`pnpm --filter @zero/wechat-optimizer-bridge test -- websocket.test.ts server.test.ts`

预期：PASS。

- [ ] **步骤 7：Commit**

```bash
git add packages/wechat-optimizer-bridge/src/websocket.ts packages/wechat-optimizer-bridge/src/websocket.test.ts packages/wechat-optimizer-bridge/src/server.ts packages/wechat-optimizer-bridge/src/server.test.ts
git commit -m "feat: add bridge websocket heartbeat and events"
```

### 任务 7：将 Inspector 改为带路由的线上 UI Bridge Client

**文件：**
- 创建：`packages/wechat-optimizer-inspector/src/bridge-client.ts`
- 创建：`packages/wechat-optimizer-inspector/src/router.ts`
- 创建：`packages/wechat-optimizer-inspector/src/home.ts`
- 创建：`packages/wechat-optimizer-inspector/src/analysis.ts`
- 创建：`packages/wechat-optimizer-inspector/src/error.ts`
- 创建：`packages/wechat-optimizer-inspector/src/source-modal.ts`
- 创建：`packages/wechat-optimizer-inspector/src/remote-app.ts`
- 创建：`packages/wechat-optimizer-inspector/src/bridge-client.test.ts`
- 创建：`packages/wechat-optimizer-inspector/src/router.test.ts`
- 修改：`packages/wechat-optimizer-inspector/src/visualize.ts`
- 修改：`packages/wechat-optimizer-inspector/src/server.ts`
- 修改：`packages/wechat-optimizer-inspector/src/cli.ts`
- 修改：`packages/wechat-optimizer-inspector/src/visualize.test.ts`

- [ ] **步骤 1：编写失败测试**

```ts
it('connects to a bridge and exposes its negotiated capabilities', async () => {
  const client = new BridgeClient({ baseUrl: 'http://127.0.0.1:4173' })
  const health = await client.health()
  expect(health.capabilities.sourceRead).toBe(true)
})

it('reconnects with the configured delays after websocket close', async () => {
  const client = new BridgeClient({ reconnectDelays: [1, 2] })
  client.handleClose()
  expect(client.state).toBe('reconnecting')
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`pnpm --filter @zero/wechat-optimizer-inspector test -- bridge-client.test.ts visualize.test.ts`

预期：FAIL，Inspector 尚无 Bridge Client 和源码弹窗。

- [ ] **步骤 3：实现地址连接和能力协商**

UI 输入 Bridge HTTP 地址，推导 `/source` WS 地址，读取 health/manifest/summary/config；Token 只保存在内存，能力不可用时显示降级状态。

- [ ] **步骤 4：先写路由状态测试**

```ts
it('starts at home after a successful bridge connection', () => {
  expect(resolveRoute({ connection: 'connected' })).toBe('/')
})

it('navigates to error when the bridge connection fails', () => {
  expect(resolveRoute({ connection: 'failed', error: { kind: 'connection-refused' } })).toBe('/error')
})

it('opens analysis only after the project manifest is available', () => {
  expect(resolveRoute({ connection: 'connected', manifest: true, intent: 'analysis' })).toBe('/analysis')
})
```

- [ ] **步骤 5：运行路由测试确认失败**

运行：`pnpm --filter @zero/wechat-optimizer-inspector test -- router.test.ts`

预期：FAIL，尚无路由状态机和三页入口。

- [ ] **步骤 6：实现三页路由**

实现固定路由：

```ts
type AppRoute = '/' | '/analysis' | '/error'
```

主页只加载并展示 `health`、`manifest`、`summary`、`config`；分析页按需加载 stage、decisions、diagnostics 和节点详情；错误页展示结构化错误、Retry、Back to Home 和 Copy diagnostic。

- [ ] **步骤 7：实现连接错误跳转**

health、协议协商、授权和 WebSocket 失败时进入 `/error`；重试成功回到 `/`；错误信息不得包含 Token、绝对路径、堆栈和敏感配置。

- [ ] **步骤 8：实现授权引导**

首次源码操作显示授权码输入弹窗；成功后保存当前内存会话 Token，授权取消或失效时不阻塞主页统计和分析页的只读依赖图浏览。

- [ ] **步骤 9：实现源码查看弹窗**

分析页节点详情增加 `View source`，加载 resolve/read，展示路径、包版本、行列、语言、代码和复制按钮；无法映射显示 warning reason。

- [ ] **步骤 10：实现本地打开和实时刷新**

分析页增加 `Open in local editor`，复用 `/api/source/open`；监听报告/配置事件后只刷新相关数据，源码弹窗不强制关闭。

- [ ] **步骤 11：保留兼容静态命令**

保留 `wechat-inspector-legacy run` 生成静态报告的能力，增加迁移提示；不在该命令中引入项目源码权限。

- [ ] **步骤 12：运行测试确认通过**

运行：`pnpm --filter @zero/wechat-optimizer-inspector test && pnpm typecheck:inspector && pnpm build:inspector`

预期：现有图表、弹窗、导出测试、路由测试和新增 Bridge Client 测试全部 PASS。

- [ ] **步骤 13：Commit**

```bash
git add packages/wechat-optimizer-inspector
git commit -m "feat: connect inspector ui to local bridge"
```

### 任务 8：拆分并扩展 MCP 包

**文件：**
- 创建：`packages/wechat-optimizer-mcp/src/server.ts`
- 创建：`packages/wechat-optimizer-mcp/src/resources.ts`
- 创建：`packages/wechat-optimizer-mcp/src/prompts.ts`
- 创建：`packages/wechat-optimizer-mcp/src/cli.ts`
- 创建：`packages/wechat-optimizer-mcp/src/mcp.test.ts`
- 修改：`packages/wechat-optimizer-inspector/src/mcp.ts`
- 修改：`packages/wechat-optimizer-inspector/src/mcp.test.ts`

- [ ] **步骤 1：编写失败测试**

```ts
it('registers project, source, package, config, and diagnostics tools', async () => {
  const client = await createTestMcpClient(fixtureRoot)
  const tools = await client.listTools()
  expect(tools.tools.map(tool => tool.name)).toEqual(expect.arrayContaining([
    'inspect_project_manifest',
    'resolve_source_location',
    'read_source_file',
    'open_source_file',
    'inspect_package_manifest',
    'inspect_optimizer_config',
    'inspect_diagnostics',
  ]))
})

it('retains the existing graph and comparison tools', async () => {
  const client = await createTestMcpClient(fixtureRoot)
  const tools = await client.listTools()
  expect(tools.tools.map(tool => tool.name)).toEqual(expect.arrayContaining([
    'inspect_dependency_graph',
    'compare_optimization_stages',
    'find_cross_subpackage_references',
    'get_strategy_decisions',
  ]))
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`pnpm --filter @zero/wechat-optimizer-inspector test -- mcp.test.ts && pnpm --filter @zero/wechat-optimizer-mcp test -- mcp.test.ts`

预期：新 MCP 包测试失败，现有 Inspector 测试尚未完成迁移。

- [ ] **步骤 3：迁移现有工具**

将 `inspect_dependency_graph`、`compare_optimization_stages`、`find_cross_subpackage_references`、`get_strategy_decisions` 迁移到 MCP 包，所有数据来自 Core；保留只读标注和旧输入兼容。

- [ ] **步骤 4：注册新工具**

注册 `inspect_project_manifest`、`resolve_source_location`、`read_source_file`、`open_source_file`、`inspect_package_manifest`、`inspect_optimizer_config`、`inspect_diagnostics`。`open_source_file` 标记非只读但非破坏性，并受 `source.allowOpen` 控制。

- [ ] **步骤 5：注册 Resources 和 Prompt**

保留报告 URI，新增项目 manifest/config/diagnostics/package URI；扩展 `diagnose_subpackage_optimization` 按规格定义的调用顺序，不读取完整源码 Resource。

- [ ] **步骤 6：实现默认直连 Core**

MCP CLI 使用当前工作目录作为 project root，直接装配 Core；不自动启动 Bridge，不依赖在线 UI。

- [ ] **步骤 7：运行测试确认通过**

运行：`pnpm --filter @zero/wechat-optimizer-mcp test && pnpm --filter @zero/wechat-optimizer-inspector test -- mcp.test.ts && pnpm typecheck`

预期：MCP 工具、Resource、Prompt 和兼容测试 PASS。

- [ ] **步骤 8：Commit**

```bash
git add packages/wechat-optimizer-mcp packages/wechat-optimizer-inspector/src/mcp.ts packages/wechat-optimizer-inspector/src/mcp.test.ts
git commit -m "feat: split and extend optimizer mcp package"
```

### 任务 9：更新小程序非阻塞接入和本地备份流程

**文件：**
- 修改：`/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/vite.config.mts`
- 创建或修改：`/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/inspector.config.ts`
- 修改：`/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/package.json`
- 修改：`scripts/link-app.mjs`
- 修改：`scripts/unlink-app.mjs`
- 创建：`scripts/pack-local-backup.mjs`
- 创建：`scripts/pack-local-backup.test.mjs`

- [ ] **步骤 1：编写失败测试**

```js
test('backup manifest contains package tarballs and versions', async () => {
  const result = await runBackupScript({ projectRoot: fixtureProject })
  assert.equal(result.packages['@zero/wechat-optimizer'].version, '1.0.0')
  assert.ok(result.packages['@zero/wechat-optimizer'].tarball.endsWith('.tgz'))
})

test('disabled optimizer control does not add business options to vite config', () => {
  const source = readViteConfig(fixtureProject)
  assert.doesNotMatch(source, /Optimization\(\{[\s\S]*dependencies:/)
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`node --test scripts/pack-local-backup.test.mjs`

预期：FAIL，尚未有版本化 tarball backup 脚本和新配置入口。

- [ ] **步骤 3：迁移小程序 Vite 注册**

将 Optimizer 调用改为只传：

```ts
Optimization({
  enabled: process.env.ZERO_UNIAPP_OPTIMIZER === 'true',
  configFile: 'inspector.config.ts',
})
```

具体 `features`、`mainPackage`、`dependencies`、`report`、`logger` 移入项目根目录 `inspector.config.ts`；默认环境变量不启用新能力，保持稳定施工路径。

- [ ] **步骤 4：实现本地 tarball backup 脚本**

脚本执行三个包的构建和 `pnpm pack`，写入 `vendor/zero-uniapp-local-packages/<timestamp>/`，生成包名、版本、来源 commit、构建时间和安装命令 README；不修改软链接。

- [ ] **步骤 5：更新 link/unlink 脚本**

脚本支持链接 Core/Optimizer/Inspector/MCP/Bridge，并保留原有应用包恢复能力；任何失败不得删除原有链接，先写入可恢复备份。

- [ ] **步骤 6：运行测试确认通过**

运行：`node --test scripts/pack-local-backup.test.mjs && pnpm check:consumer-entry`

预期：脚本测试 PASS，消费者入口检查 PASS。

- [ ] **步骤 7：Commit**

```bash
git add scripts/pack-local-backup.mjs scripts/pack-local-backup.test.mjs scripts/link-app.mjs scripts/unlink-app.mjs
git commit -m "chore: add non-blocking local package backup flow"
```

### 任务 10：真实小程序分阶段验证

**文件：**
- 不新增业务代码文件。
- 测试产物：`/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/dist/`。
- 报告目录：`/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/node_modules/.cache/zero-wechat-optimizer/`。

- [ ] **步骤 1：验证关闭路径**

运行：`cd /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni && ZERO_UNIAPP_OPTIMIZER=false npm run build:mp-weixin`

预期：小程序构建完成，未启动新的源码 Bridge，不影响业务产物。

- [ ] **步骤 2：生成 before 微信分析**

运行：`npm run build:mp-weixin:before`

预期：before 报告和微信包体积快照生成。

- [ ] **步骤 3：使用 tarball 切换候选包**

运行：`pnpm add --save-dev ./vendor/zero-uniapp-local-packages/<timestamp>/zero-wechat-optimizer-1.0.0.tgz ./vendor/zero-uniapp-local-packages/<timestamp>/zero-wechat-optimizer-inspector-1.0.0.tgz`

预期：只改变包来源，不修改业务代码。

- [ ] **步骤 4：验证开启路径**

运行：`ZERO_UNIAPP_OPTIMIZER=true npm run build:mp-weixin`

预期：构建、after 报告和微信包体积快照生成；分包策略命中可在 report decisions 中解释。

- [ ] **步骤 5：启动 Bridge 和在线 UI**

运行：`npx wechat-inspector run --project-root /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni --host 127.0.0.1 --port 4173`

在在线 UI 输入 Bridge 地址，使用终端授权码连接，验证 manifest、配置、阶段图、策略、诊断和源码弹窗。

- [ ] **步骤 6：验证源码和编辑器能力**

点击节点，验证 `resolve_source_location`、源码读取、行列定位、VS Code 打开和系统编辑器回退；验证 WebSocket 心跳和断线重连。

- [ ] **步骤 7：验证回退**

关闭 `ZERO_UNIAPP_OPTIMIZER`，重新运行 `npm run build:mp-weixin`，确认不需要修改业务代码即可恢复稳定路径。

- [ ] **步骤 8：记录验证结果**

将实际命令、构建结果、报告可用性、浏览器连接、授权、源码打开和回退结果写入候选版本备份 README；不得把“构建通过”描述为“微信运行时已验证”。

---

## Final Verification Checklist

- [ ] `pnpm test`。
- [ ] `pnpm typecheck`。
- [ ] `pnpm build`。
- [ ] `git diff --check`。
- [ ] `npm run build:mp-weixin` with optimizer disabled。
- [ ] `npm run build:mp-weixin` with optimizer explicitly enabled。
- [ ] Bridge health, authorization, HTTP API and WS heartbeat。
- [ ] Online UI source mapping, source modal, editor fallback and live refresh。
- [ ] MCP tools, Resources and Prompt。
- [ ] Tarball backup installation and rollback。
