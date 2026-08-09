# `@zero/wechat-optimizer-inspector` MCP 测试规格

## 1. 目标

为 Inspector 的 MCP 服务建立可执行、可回归的 Vitest 测试规范，覆盖工具、资源、Prompt、输入校验、报告目录契约和只读边界。

测试对象：

```text
packages/wechat-optimizer-inspector/src/mcp.ts
```

核心入口：

```ts
createInspectorMcpServer(reportDir)
startInspectorMcpServer(reportDir)
```

测试不得触发 uni-app 构建、不得写入源码、不得修改优化报告或微信小程序产物。

## 2. 当前风险与测试前置契约

### 2.1 报告目录必须统一为项目根目录

`loadOptimizerReports(projectRoot)` 会从固定目录读取报告：

```text
<projectRoot>/node_modules/.cache/zero-wechat-optimizer
```

因此 MCP 的 `reportDir` 参数语义固定为 **项目根目录**，而不是缓存目录本身。

资源读取也必须使用同一个已解析的缓存目录。不得出现以下两套路径：

```text
loadOptimizerReports(<projectRoot>)
path.join(<projectRoot>, 'dependency-graph.after.json')
```

首套路径会读取缓存目录，第二套路径却读取项目根目录，二者不一致。测试必须先锁定正确契约，并在实现中统一资源读取路径。

### 2.2 固定报告文件

每个 MCP 集成测试使用真实临时目录和以下 fixture 文件：

```text
<temporary-project>/
└── node_modules/.cache/zero-wechat-optimizer/
    ├── dependency-graph.before.json
    ├── dependency-graph.plan.json
    ├── dependency-graph.after.json
    ├── strategy-decisions.json
    ├── wechat-size.before.json
    └── wechat-size.after.json
```

禁止继续使用已废弃或无效的文件名，例如：

```text
static-dependency-graph.raw.json
static-dependency-graph.core.json
artifact-dependency-graph.final.json
node-modules-strategy-decisions.json
```

### 2.3 测试隔离

- 使用 `fs.mkdtempSync()` 创建临时项目根目录。
- 使用 `afterEach()` 删除临时目录。
- 使用 MCP SDK 的 `InMemoryTransport.createLinkedPair()` 连接真实 `Client` 和真实 `McpServer`。
- 不 mock MCP 协议对象，不通过访问私有内部字段断言工具注册结果。
- 文件系统 fixture 使用真实临时文件；只有 `startInspectorMcpServer()` 的 stdio transport 需要以 `vi.mock()` 隔离。

## 3. 测试文件与命名

测试文件保持相邻命名：

```text
src/mcp.test.ts
```

测试名称采用：

```text
<被测能力>_<场景>_<预期结果>
```

示例：

```ts
it('inspect_dependency_graph_默认after阶段_返回完整归一化图谱', async () => {})
it('get_strategy_decisions_包名和策略名同时筛选_仅返回交集决策', async () => {})
it('resource_after_报告文件不存在_返回明确错误', async () => {})
```

测试描述可以使用中文，函数、fixture 和变量使用英文完整词，不使用单字符变量。

## 4. Fixture 设计

### 4.1 最小图谱数据

`before`、`plan`、`after` 不能都为空。fixture 至少包含：

- 一个主包节点 `main-entry`。
- 两个属于不同分包的节点 `client-entry` 与 `course-entry`。
- 一个 `node_modules` 节点 `swiper-module`。
- `main-entry -> swiper-module -> client-entry` 链路。
- `course-entry -> client-entry` 的跨分包静态引用。
- 至少一条诊断信息。

三阶段应具有可预测差异，便于断言 `compare_optimization_stages` 的精确增减，而不是只断言类型正确。

### 4.2 策略决策数据

fixture 至少包含三条 decision：

```json
[
  { "packageName": "swiper", "strategyName": "client-shared", "subpackage": "pages-client" },
  { "packageName": "@xiaoe/shop-decoration-basic", "strategyName": "decoration", "subpackage": "pages-decoration" },
  { "packageName": "swiper", "strategyName": "fallback", "subpackage": "common" }
]
```

用于验证 package、strategy、双条件交集以及无匹配结果。

### 4.3 微信体积数据

为 `wechat-size.before.json` 和 `wechat-size.after.json` 提供主包和至少两个分包数据，用于验证 MCP summary 能稳定包含 `sizeComparison`，并为图表后续用例共享 fixture。

## 5. 必测能力矩阵

| 编号 | 被测能力 | 场景 | 关键断言 |
| --- | --- | --- | --- |
| M01 | 服务元数据 | 建立 InMemory MCP 连接 | 名称、版本、只读 instructions 正确 |
| M02 | 工具注册 | `listTools` | 四个工具名、输入 schema、`readOnlyHint: true` |
| M03 | 资源注册 | `listResources` | `before`、`plan`、`after`、`summary` URI 使用缓存目录 basename |
| M04 | 图谱读取 | 未传 `stage` | 默认读取 `after`，返回完整 nodes、links、diagnostics、summary |
| M05 | 图谱筛选 | 传已存在 `moduleId` | 仅返回该节点和所有入/出边 |
| M06 | 图谱筛选 | 传不存在 `moduleId` | 返回空 nodes 与空 links，保留请求 stage/moduleId |
| M07 | 阶段回退 | 请求不存在的阶段报告 | 返回零值 stage，而不是 `undefined` 或异常 |
| M08 | 阶段对比 | `before -> after` | 精确断言 nodes、links、packages、subpackages、duplicates、diagnostics 的差值 |
| M09 | 阶段对比 | `after -> before` | 精确断言全部反向差值 |
| M10 | 跨分包引用 | 调用工具 | 仅返回跨 main/subpackage 或跨分包的静态引用；同分包边不得出现 |
| M11 | 决策筛选 | 仅 `packageName` | 返回该 package 的全部决策 |
| M12 | 决策筛选 | 仅 `strategyName` | 返回该策略的全部决策 |
| M13 | 决策筛选 | package + strategy | 返回两条件交集 |
| M14 | 决策筛选 | 无匹配条件 | 返回空数组，不抛错 |
| M15 | 原始资源 | 读取 before/plan/after resource | 内容与对应 JSON 文件逐字节一致 |
| M16 | 汇总资源 | 读取 summary resource | JSON 可解析，包含三阶段、decisions、crossSubpackageReferences、sizeComparison |
| M17 | 缺失资源 | 删除一个依赖图文件后读取 | 返回包含完整文件路径和 `Report file not found` 的明确错误 |
| M18 | Prompt | 无 focus | 返回默认诊断重点并声明只读 |
| M19 | Prompt | 指定 focus | Prompt 文本包含原始 focus 值 |
| M20 | 输入校验 | `stage: 'invalid'` | MCP 返回 schema validation error，handler 不执行 |
| M21 | 输入校验 | 非字符串 `moduleId` | MCP 返回 schema validation error，handler 不执行 |
| M22 | 只读边界 | 所有 tool/resource/prompt 调用后 | fixture 文件内容与调用前完全相同 |
| M23 | stdio 启动 | 调用 `startInspectorMcpServer` | mock transport 被构造，`server.connect` 被调用一次 |
| M24 | 目录契约 | 传项目根目录 | tools 和 resources 都从同一个缓存目录读取，无根目录文件读取 |

M01–M24 是最低用例集合。每个用例至少包含一项业务断言；涉及数组时优先断言完整对象或精确字段组合，不使用“长度大于零”替代行为断言。

## 6. 关键断言示例

### 6.1 调用工具

```ts
const result = await client.callTool({
  name: 'inspect_dependency_graph',
  arguments: { stage: 'after', moduleId: 'swiper-module' },
})

expect(result.isError).not.toBe(true)
expect(JSON.parse(result.content[0].text)).toEqual({
  stage: 'after',
  moduleId: 'swiper-module',
  nodes: [expect.objectContaining({ id: 'swiper-module' })],
  links: expect.arrayContaining([
    expect.objectContaining({ source: 'main-entry', target: 'swiper-module' }),
    expect.objectContaining({ source: 'swiper-module', target: 'client-entry' }),
  ]),
})
```

### 6.2 验证资源目录契约

```ts
const projectRoot = createReportFixture()
const cacheDir = path.join(projectRoot, 'node_modules/.cache/zero-wechat-optimizer')
const rawAfter = fs.readFileSync(path.join(cacheDir, 'dependency-graph.after.json'), 'utf8')

const resource = await client.readResource({
  uri: `optimizer://reports/${path.basename(projectRoot)}/after`,
})

expect(resource.contents[0].text).toBe(rawAfter)
```

### 6.3 验证无写入

在 fixture 创建后记录固定报告文件的内容快照。所有 MCP 调用完成后逐一重新读取并严格比较：

```ts
expect(readFixtureSnapshot(projectRoot)).toEqual(snapshotBeforeCalls)
```

不得以 `mtime` 代替内容对比，避免文件系统精度差异导致偶败。

## 7. Mock 规则

| 依赖 | 方法 | 原因 |
| --- | --- | --- |
| 优化报告文件 | 真实临时文件 | 验证路径、JSON 读取、缺失文件和只读行为 |
| MCP Client / Server | 真实 SDK + InMemoryTransport | 验证 JSON-RPC schema、tool/resource/prompt 注册和响应形状 |
| `StdioServerTransport` | `vi.mock()` | 避免测试进程占用标准输入输出 |
| 时间、网络、环境变量 | 不使用 | 当前 MCP 不依赖这些系统资源 |

禁止：

- mock `createInspectorMcpServer` 本身。
- 通过 `as any` 调用私有 handler。
- mock `fs.readFileSync` 来伪造报告目录成功路径。
- 在断言中依赖操作系统临时目录的完整绝对路径，除明确验证错误信息外。

## 8. 覆盖率与质量门槛

以 `src/mcp.ts` 为目标，完成本规格后应达到：

| 指标 | 阈值 | 计算方式 |
| --- | --- | --- |
| 行覆盖率 | ≥ 80% | 被执行有效行 / 有效行 |
| 分支覆盖率 | ≥ 75% | 已覆盖条件分支 / 总条件分支 |
| 函数覆盖率 | 100% | `createInspectorMcpServer`、所有内部 handler 路径、`requireReportFile`、`startInspectorMcpServer` 均被覆盖 |
| 通过率 | 100% | 所有 MCP 单测必须通过 |

人工覆盖率核对时，至少确认以下分支被执行：

- `inspect_dependency_graph` 的默认、筛选、空结果分支。
- `getStage` 的存在与零值回退分支。
- `get_strategy_decisions` 的 package、strategy、交集和无匹配分支。
- `requireReportFile` 的存在与不存在分支。
- Prompt 的默认 focus 与自定义 focus 分支。

## 9. 执行命令

```bash
pnpm --filter @zero/wechat-optimizer-inspector test
pnpm --filter @zero/wechat-optimizer-inspector test -- --coverage
pnpm --filter @zero/wechat-optimizer-inspector build
```

如果当前 Vitest 配置未启用 coverage provider，先补充 package 开发依赖和配置；不得把覆盖率脚本伪装为已执行通过。

## 10. 验收清单

- [ ] M01–M24 全部实现且通过。
- [ ] 临时 fixture 目录在每个用例后被清理。
- [ ] 没有测试连接真实 stdio、网络、微信开发者工具或构建进程。
- [ ] 工具、资源和 Prompt 的输入/输出都经真实 MCP 客户端验证。
- [ ] 项目根目录与固定缓存目录的路径契约有失败前红测和修复后绿测。
- [ ] 只读语义通过报告文件内容快照验证。
- [ ] 行覆盖率、分支覆盖率、函数覆盖率和通过率达到本规格阈值。

## 11. 非目标

- 不在本轮测试中验证 Inspector 浏览器可视化、Chart.js 或 PNG/SVG 导出。
- 不运行 `npm run build:mp-weixin`，MCP 是报告读取层，不是构建执行层。
- 不通过 MCP 修改 `pages.json`、策略配置、报告或小程序产物。
- 不使用真实 MCP host 或真实 IDE 会话作为单元测试替代品。
