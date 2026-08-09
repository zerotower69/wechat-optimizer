# Inspector MCP 报告契约测试实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 修复 MCP 项目根目录/缓存目录读取契约，并以真实 InMemory MCP 客户端覆盖工具、资源、Prompt、校验和只读语义。

**架构：** `report.ts` 继续唯一决定缓存目录；`mcp.ts` 从 `loadOptimizerReports()` 返回的 `reportDir` 读取 raw resources。测试使用真实临时报告文件与 MCP SDK InMemory transport，只有 stdio transport 使用 mock。

**技术栈：** TypeScript、Vitest、`@modelcontextprotocol/sdk`、Node `fs`/`os`/`path`。

---

## 文件结构

| 文件 | 职责 |
| --- | --- |
| 修改：`packages/wechat-optimizer-inspector/src/mcp.ts` | 统一项目根目录与缓存目录，暴露可测试的无副作用资源读取路径。 |
| 修改：`packages/wechat-optimizer-inspector/src/mcp.test.ts` | 构造真实 fixture，覆盖 M01–M24。 |
| 修改：`packages/wechat-optimizer-inspector/package.json` | 增加 coverage script 和 V8 coverage provider。 |
| 创建：`packages/wechat-optimizer-inspector/vitest.config.ts` | 限定测试文件、配置 V8 coverage 的 mcp.ts 阈值。 |

本计划不包含 git commit 步骤：当前工作区尚有未跟踪初始化文件，且用户未请求提交。

### 任务 1：先锁定项目根目录到缓存目录的失败测试

**文件：**
- 修改：`packages/wechat-optimizer-inspector/src/mcp.test.ts`
- 修改：`packages/wechat-optimizer-inspector/src/mcp.ts`

- [ ] **步骤 1：创建可复用报告 fixture helper**

在 `mcp.test.ts` 中实现：

```ts
function createReportFixture() {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-inspector-mcp-'))
  temporaryDirectories.push(projectRoot)
  const cacheDir = path.join(projectRoot, 'node_modules/.cache/zero-wechat-optimizer')
  fs.mkdirSync(cacheDir, { recursive: true })
  fs.writeFileSync(path.join(cacheDir, 'dependency-graph.before.json'), JSON.stringify(beforeReport))
  fs.writeFileSync(path.join(cacheDir, 'dependency-graph.plan.json'), JSON.stringify(planReport))
  fs.writeFileSync(path.join(cacheDir, 'dependency-graph.after.json'), JSON.stringify(afterReport))
  fs.writeFileSync(path.join(cacheDir, 'strategy-decisions.json'), JSON.stringify(strategyDecisions))
  fs.writeFileSync(path.join(cacheDir, 'wechat-size.before.json'), JSON.stringify(wechatBefore))
  fs.writeFileSync(path.join(cacheDir, 'wechat-size.after.json'), JSON.stringify(wechatAfter))
  return { projectRoot, cacheDir }
}
```

fixture 的 after report 必须含 `main-entry -> swiper-module -> client-entry`、`course-entry -> client-entry`、跨分包静态引用和至少一条诊断。

- [ ] **步骤 2：编写资源读取失败测试**

```ts
it('resource_after_projectRootInput_readsTheFixedCacheReport', async () => {
  const { projectRoot, cacheDir } = createReportFixture()
  const { client, close } = await connectMcp(projectRoot)

  const result = await client.readResource({
    uri: `optimizer://reports/${path.basename(projectRoot)}/after`,
  })

  expect(result.contents[0].text).toBe(fs.readFileSync(path.join(cacheDir, 'dependency-graph.after.json'), 'utf8'))
  await close()
})
```

- [ ] **步骤 3：运行测试确认失败**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- src/mcp.test.ts
```

预期：FAIL，错误包含 `Report file not found`，路径错误地指向项目根目录。

- [ ] **步骤 4：实现单一缓存目录读取**

将 `mcp.ts` 中的加载器改为：

```ts
const loadReports = () => loadOptimizerReports(resolvedProjectRoot)
const loadModel = () => createVisualizationModel(loadReports())
const reportCacheDir = () => loadReports().reportDir
```

资源 handler 只能使用：

```ts
const filePath = path.join(reportCacheDir(), filename)
```

`buildId` 使用 `path.basename(resolvedProjectRoot)`，确保 MCP URI 稳定且与 CLI 当前工作目录一致。

- [ ] **步骤 5：运行测试确认通过**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- src/mcp.test.ts
```

预期：PASS；resource after 内容逐字节等于 fixture 文件。

### 任务 2：覆盖工具的正常、边界和校验行为

**文件：**
- 修改：`packages/wechat-optimizer-inspector/src/mcp.test.ts`

- [ ] **步骤 1：编写工具注册与默认图谱测试**

```ts
const tools = await client.listTools()
expect(tools.tools.map(tool => tool.name)).toEqual([
  'inspect_dependency_graph',
  'compare_optimization_stages',
  'find_cross_subpackage_references',
  'get_strategy_decisions',
])
expect(tools.tools.every(tool => tool.annotations?.readOnlyHint === true)).toBe(true)

const graph = await callJson(client, 'inspect_dependency_graph', {})
expect(graph).toMatchObject({ stage: 'after', summary: { nodes: 4, links: 3 } })
```

- [ ] **步骤 2：编写模块筛选、空结果和阶段回退测试**

```ts
expect(await callJson(client, 'inspect_dependency_graph', { moduleId: 'swiper-module' })).toMatchObject({
  nodes: [expect.objectContaining({ id: 'swiper-module' })],
  links: [
    expect.objectContaining({ source: 'main-entry', target: 'swiper-module' }),
    expect.objectContaining({ source: 'swiper-module', target: 'client-entry' }),
  ],
})
expect(await callJson(client, 'inspect_dependency_graph', { moduleId: 'missing-module' })).toMatchObject({ nodes: [], links: [] })
expect(await callJson(client, 'inspect_dependency_graph', { stage: 'plan' })).toMatchObject({ stage: 'plan' })
```

使用仅有 before report 的 fixture 再断言 `plan` 返回 nodes/links/diagnostics 均为空且 summary 全为 `0`。

- [ ] **步骤 3：编写阶段对比、跨分包与策略交集测试**

```ts
expect(await callJson(client, 'compare_optimization_stages', { from: 'before', to: 'after' })).toEqual({
  from: 'before', to: 'after',
  summary: { nodes: 1, links: 1, packages: 1, subpackages: 1, duplicatePackages: 0, diagnostics: 1 },
})
expect(await callJson(client, 'find_cross_subpackage_references', {})).toEqual([
  expect.objectContaining({ source: 'course-entry', target: 'client-entry', sourceSubpackage: 'pages-course', targetSubpackage: 'pages-client' }),
])
expect(await callJson(client, 'get_strategy_decisions', { packageName: 'swiper', strategyName: 'client-shared' })).toEqual([
  expect.objectContaining({ packageName: 'swiper', strategyName: 'client-shared' }),
])
```

- [ ] **步骤 4：编写非法输入测试**

```ts
const invalidStage = await client.callTool({ name: 'inspect_dependency_graph', arguments: { stage: 'invalid' } })
expect(invalidStage.isError).toBe(true)
const invalidModuleId = await client.callTool({ name: 'inspect_dependency_graph', arguments: { moduleId: 1 } })
expect(invalidModuleId.isError).toBe(true)
```

- [ ] **步骤 5：运行工具测试确认通过**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- src/mcp.test.ts
```

预期：PASS；工具结果和 schema error 都通过真实 MCP Client 获得。

### 任务 3：覆盖资源、Prompt 和只读边界

**文件：**
- 修改：`packages/wechat-optimizer-inspector/src/mcp.test.ts`

- [ ] **步骤 1：编写 resources 与 summary 测试**

```ts
const resources = await client.listResources()
expect(resources.resources.map(resource => resource.uri)).toEqual([
  `optimizer://reports/${path.basename(projectRoot)}/before`,
  `optimizer://reports/${path.basename(projectRoot)}/plan`,
  `optimizer://reports/${path.basename(projectRoot)}/after`,
  `optimizer://reports/${path.basename(projectRoot)}/summary`,
])
const summary = JSON.parse((await client.readResource({ uri: `optimizer://reports/${path.basename(projectRoot)}/summary` })).contents[0].text)
expect(summary).toMatchObject({ schemaVersion: 1, sizeComparison: expect.any(Object) })
```

- [ ] **步骤 2：编写缺失 resource 测试**

```ts
fs.rmSync(path.join(cacheDir, 'dependency-graph.plan.json'))
await expect(client.readResource({ uri: `optimizer://reports/${path.basename(projectRoot)}/plan` }))
  .rejects.toThrow(path.join(cacheDir, 'dependency-graph.plan.json'))
```

- [ ] **步骤 3：编写 Prompt 和只读快照测试**

```ts
const beforeSnapshot = readFixtureSnapshot(cacheDir)
const prompt = await client.getPrompt({ name: 'diagnose_subpackage_optimization', arguments: { focus: 'pages-client' } })
expect(prompt.messages[0].content.text).toContain('pages-client')
await callJson(client, 'find_cross_subpackage_references', {})
await client.readResource({ uri: `optimizer://reports/${path.basename(projectRoot)}/summary` })
expect(readFixtureSnapshot(cacheDir)).toEqual(beforeSnapshot)
```

- [ ] **步骤 4：运行资源、Prompt 与只读测试确认通过**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- src/mcp.test.ts
```

预期：PASS；任何 tool/resource/prompt 调用后 fixture 内容未变化。

### 任务 4：隔离 stdio 启动并配置 coverage

**文件：**
- 修改：`packages/wechat-optimizer-inspector/src/mcp.test.ts`
- 修改：`packages/wechat-optimizer-inspector/package.json`
- 创建：`packages/wechat-optimizer-inspector/vitest.config.ts`

- [ ] **步骤 1：编写 `startInspectorMcpServer` 失败测试**

在该 test file 顶部 mock transport：

```ts
const connect = vi.fn().mockResolvedValue(undefined)
vi.mock('@modelcontextprotocol/sdk/server/stdio.js', () => ({
  StdioServerTransport: vi.fn(() => ({ transport: true })),
}))
```

测试：

```ts
it('startInspectorMcpServer_stdioTransport_connectsOnce', async () => {
  const server = await import('./mcp')
  const connectSpy = vi.spyOn(McpServer.prototype, 'connect').mockResolvedValue(undefined)
  await server.startInspectorMcpServer(createReportFixture().projectRoot)
  expect(connectSpy).toHaveBeenCalledTimes(1)
})
```

- [ ] **步骤 2：运行 stdio 测试确认失败**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- src/mcp.test.ts
```

预期：FAIL，当前 mock 或 import 顺序尚未覆盖 stdio handler。

- [ ] **步骤 3：实现稳定 mock 顺序并添加 coverage 配置**

将 `vi.mock()` 放在 `mcp.ts` import 前，并使用 `await import('./mcp')`。安装 coverage provider：

```bash
pnpm --filter @zero/wechat-optimizer-inspector add -D @vitest/coverage-v8
```

创建配置：

```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/mcp.ts'],
      thresholds: { lines: 80, branches: 75, functions: 100, statements: 80 },
    },
  },
})
```

在 `package.json` 新增：

```json
"test:coverage": "vitest run --coverage"
```

- [ ] **步骤 4：运行 coverage 与 build**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test:coverage
pnpm --filter @zero/wechat-optimizer-inspector build
```

预期：退出码 `0`；`src/mcp.ts` 达到 lines ≥80、branches ≥75、functions =100。
