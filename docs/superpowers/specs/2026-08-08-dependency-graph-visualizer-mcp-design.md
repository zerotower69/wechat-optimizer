# uni-app 分包依赖图可视化与 MCP 工具规格

**状态：** 待评审
**日期：** 2026-08-08
**适用项目：** `psy-sdk-uni` 及其 `vite-wechat-optimizer` 插件
**文档类型：** 技术规格（Technical Specification）

## 1. 背景

`vite-wechat-optimizer` 已经能够在构建期间生成三阶段依赖图：

- `raw`：Rollup 静态模块图建立后的原始依赖关系。
- `core`：分包策略、主包保护、Chunk 归属和策略决策完成后的核心图。
- `final`：Node Modules 搬迁、主包副本清理和 `app.json` overlay 完成后，从真实微信小程序构建产物扫描得到的最终图。

目前这些数据主要用于 JSON 落盘、日志和测试验证，缺少以下能力：

1. 直观查看主包、分包和 Node Modules 的依赖关系。
2. 对比优化前后的节点、边、模块归属和重复依赖变化。
3. 定位策略命中、策略回退、跨分包引用和缺失相对引用。
4. 让后续 MCP 工具可以读取同一份结构化数据并辅助分析。

本项目需要一个与微信小程序生产构建解耦的独立工具。该工具不修改 `dist` 构建产物，不向小程序运行时注入代码，也不改变 `npm run build:mp-weixin` 的执行方式。

## 2. 目标

### 2.1 首期目标

构建一个独立的依赖图分析工具，支持：

- 使用 Vue 3 + TypeScript 实现分析页面。
- 使用 Vite 构建前端页面。
- 使用 Bun 作为工具运行时、依赖管理器和静态报告服务运行时。
- 读取 `raw`、`core`、`final` 三阶段报告。
- 使用 Canvas 绘制依赖图，避免一次性生成大量 DOM 节点。
- 使用 `d3-force` 计算力导布局；布局和筛选计算可以迁移到 Web Worker。
- 支持节点搜索、包过滤、分包过滤、引用类型过滤和依赖链高亮。
- 支持优化前后统计和差异分析。
- 为后续 MCP Server 和 MCP App 提供稳定的数据服务边界。

### 2.2 后续目标

在不重写核心数据模型的前提下，增加一个独立 MCP Server，供 AI 助手查询和分析：

- 指定构建报告中的依赖关系。
- 比较 `raw`、`core`、`final` 阶段。
- 查询某个模块的 importer 和 imported modules。
- 查询 Node Modules 策略命中和回退原因。
- 查询跨分包引用、缺失引用等诊断。
- 可选返回一个 MCP App 页面，用于交互式查看依赖图。

## 3. 非目标

首期不包含：

- 不将可视化页面注入 uni-app 或微信小程序页面。
- 不修改源代码中的 `pages.json`、业务组件归属或构建产物。
- 不替代 `vite-plugin-vue-devtools` 的 Vue 运行时调试能力。
- 不分析完整的运行时 Vue Component Tree；首期只分析构建期模块图和最终产物引用图。
- 不引入 Next.js、SSR、SEO、账号系统、权限系统和在线报告数据库。
- 不强制所有构建都启动可视化服务。
- 不把可视化和 MCP 依赖打入 `@uni-ku/bundle-optimizer` 的生产发布包。

## 4. 技术选型

### 4.1 前端框架：Vue 3

前端采用 Vue 3，而不是 React，原因如下：

1. 当前业务工程和优化插件已经处于 Vue 3 + Vite 生态，团队维护成本较低。
2. 可视化页面的主要性能瓶颈在 Canvas 绘制、图布局和数据处理，不在 Vue 与 React 的组件渲染差异。
3. Vue 3 足以承载阶段切换、筛选状态、统计卡片、详情面板和诊断列表。
4. 后续 MCP App 的 UI 层可以继续使用 Vue 3；MCP Server 本身不依赖任何前端框架。
5. 如果未来确实需要 React 版本，可以复用独立的数据核心和 Canvas 渲染器，不影响当前决策。

React 仍然是可替代方案，但不作为本项目首期实现方案。除非后续确认团队已有统一 React 平台、必须复用 React 组件库，或目标宿主明确要求 React，否则不切换。

### 4.2 构建和运行时：Vite + Bun

- Vite 负责 Vue 3 页面开发和生产构建。
- Bun 负责可视化工具的依赖安装、开发服务和静态报告服务。
- Bun 不参与 uni-app 微信小程序构建；两套构建命令相互隔离。
- 前端可以先使用 Vite 开发服务器；报告服务阶段使用 `Bun.serve` 提供 JSON 和静态页面。

推荐命令：

```bash
bun install
bun run dev
bun run build
bun run report -- --input ../node_modules/.cache/uni-ku-bundle-optimizer
```

是否使用 Bun 运行正式 MCP Server，不影响 MCP 数据协议；如果项目部署环境暂时只提供 Node.js，可保留 Node.js 兼容入口。

### 4.3 图渲染：Canvas + d3-force

首期采用自定义 Canvas 图层，`d3-force` 只负责布局计算：

- Vue 负责页面状态和业务交互。
- Canvas 负责节点、边、箭头、选中态和高亮态绘制。
- Web Worker 负责大图解析、筛选、差异计算和力导布局。
- 主线程只接收绘制所需的扁平化数据。

暂不引入 `graphology`、`sigma.js`、G6、ECharts 或 React Flow。后续如果节点规模提升至数万级，再评估 WebGL 渲染器；数据适配层和页面组件不得依赖具体渲染器。

## 5. 总体架构

```mermaid
flowchart LR
  A["uni-app 构建"] --> B["vite-wechat-optimizer"]
  B --> C["raw 图"]
  B --> D["core 图"]
  B --> E["final 产物图"]
  C --> F["报告目录"]
  D --> F
  E --> F
  F --> G["Vue 3 可视化页面"]
  F --> H["MCP Server"]
  G --> I["CanvasGraph"]
  I --> J["Web Worker / d3-force"]
  H --> K["Tools"]
  H --> L["Resources"]
  H --> M["可选 MCP App"]
```

推荐目录：

```text
visualizer/
├── package.json
├── vite.config.ts
├── index.html
├── src/
│   ├── main.ts
│   ├── App.vue
│   ├── components/
│   │   ├── GraphCanvas.vue
│   │   ├── StageSwitcher.vue
│   │   ├── FilterPanel.vue
│   │   ├── ComparisonPanel.vue
│   │   ├── StrategyPanel.vue
│   │   └── NodeDetails.vue
│   ├── graph/
│   │   ├── canvas-renderer.ts
│   │   ├── graph-adapter.ts
│   │   ├── graph-filter.ts
│   │   ├── graph-layout.ts
│   │   └── graph-diff.ts
│   ├── workers/
│   │   └── graph-worker.ts
│   └── types/
│       └── report.ts
├── server/
│   └── index.ts
└── public/
    └── reports/

mcp-server/
├── package.json
├── src/
│   ├── index.ts
│   ├── tools/
│   │   ├── inspect-dependency-graph.ts
│   │   ├── compare-optimization-stages.ts
│   │   ├── find-cross-subpackage-references.ts
│   │   └── get-strategy-decisions.ts
│   ├── resources/
│   │   └── report-resource.ts
│   └── lib/
│       ├── report-loader.ts
│       └── report-query.ts
└── tests/
```

实际落盘位置可以在后续实现计划中确定。推荐将其作为独立目录，而不是放进插件发布包的 `src` 或 `dist`。

## 6. 报告数据契约

### 6.1 输入文件

默认读取：

```text
node_modules/.cache/uni-ku-bundle-optimizer/
├── static-dependency-graph.raw.json
├── static-dependency-graph.core.json
├── artifact-dependency-graph.final.json
└── node-modules-strategy-decisions.json
```

允许通过命令行参数或页面 URL 参数指定报告目录：

```text
?report=/path/to/report-directory
```

浏览器不直接读取任意本地绝对路径。开发模式由 Bun/Vite 服务读取目录，生产静态报告通过 `--input` 将 JSON 复制到可访问的 `public/reports` 目录。

### 6.2 兼容字段

可视化层必须兼容：

- 旧的 `reports.graph` 单图报告；将其识别为 `core` 阶段。
- 新的 `reports.graphStages.raw/core/final` 三阶段报告。
- `final` 图中的 `referenceType`：
  - `require`
  - `dynamic-import`
  - `using-component`
  - `template-import`
  - `style-import`
- `placements`、`diagnostics`、`decisions` 可选字段。

### 6.3 内部统一模型

可视化层不直接依赖插件内部 TypeScript 路径。加载后转换为版本化的内部模型：

```ts
interface DependencyGraphDocument {
  schemaVersion: number
  stage: 'raw' | 'core' | 'final'
  nodes: DependencyGraphNode[]
  links: DependencyGraphLink[]
  diagnostics: DependencyDiagnostic[]
  metadata: {
    rootDir?: string
    generatedAt?: string
    sourceFile?: string
  }
}

interface DependencyGraphNode {
  id: string
  label: string
  scope?: 'main' | 'subpackage' | 'unknown'
  subpackage?: string
  packageName?: string
  chunk?: string
  strategyName?: string
  extension?: string
  status?: 'kept' | 'moved' | 'fallback' | 'missing'
}

interface DependencyGraphLink {
  source: string
  target: string
  type?: string
  referenceType?: string
  crossSubpackage?: boolean
  missing?: boolean
}
```

## 7. 可视化页面功能

### 7.1 页面布局

```text
┌────────────────────────────────────────────────────┐
│ 阶段切换｜报告目录｜刷新｜导出当前视图              │
├───────────────┬───────────────────────┬────────────┤
│ 筛选与聚合    │ Canvas 依赖图          │ 节点详情   │
│               │                       │            │
│ 主包/分包     │                       │ importer   │
│ npm 包        │                       │ imported   │
│ 引用类型      │                       │ chunk      │
│ 搜索          │                       │ strategy   │
├───────────────┴───────────────────────┴────────────┤
│ 统计：节点｜边｜移动｜回退｜重复｜诊断｜体积         │
└────────────────────────────────────────────────────┘
```

### 7.2 阶段切换

- 支持 `raw`、`core`、`final` 三个阶段。
- 当前阶段数据缺失时显示明确提示，不静默回退。
- 阶段切换后保留搜索词和筛选条件；如果选中节点不存在，清除详情状态。
- `raw → core → final` 使用稳定节点 ID，方便保持相同模块的视觉位置。

### 7.3 筛选和聚合

首期筛选条件：

- 作用域：主包、指定分包、Node Modules、未知。
- 分包根：`pages-client`、`pages-business` 等。
- npm 包：按 `packageName` 分组。
- 引用类型：`require`、`dynamic-import`、`using-component`、`template-import`、`style-import`。
- 状态：保留、移动、回退、缺失。
- 文本搜索：匹配模块 ID、包名、Chunk、策略名。

首期聚合规则：

1. 默认以分包和 Node Modules 包为聚合维度。
2. 聚合节点显示模块数量和边数量。
3. 点击聚合节点展开其内部模块。
4. 选择单个模块后，只显示其 importer、imported modules 和一层跨分包邻居。
5. 提供「显示完整图」开关，但默认不启用完整大图。

### 7.4 对比分析

对比面板至少显示：

| 指标 | raw | core | final | 变化 |
|---|---:|---:|---:|---:|
| 节点数 |  |  |  |  |
| 边数 |  |  |  |  |
| 主包节点数 |  |  |  |  |
| 分包节点数 |  |  |  |  |
| 移动模块数 |  |  |  |  |
| 主包重复副本 |  |  |  |  |
| 策略回退数 |  |  |  |  |
| 跨分包引用数 |  |  |  |  |
| 缺失引用数 |  |  |  |  |

差异分类：

- `added`：后阶段新增节点或边。
- `removed`：后阶段消失的节点或边。
- `moved`：节点仍存在，但作用域、分包或 Chunk 发生变化。
- `duplicated`：同一逻辑包在多个分包出现副本。
- `diagnostic`：最终产物扫描发现的风险。

### 7.5 节点详情

选中节点后展示：

- 模块完整 ID。
- 模块相对路径。
- 当前作用域和分包根。
- 当前 Chunk。
- npm 包名。
- 命中的策略名。
- 策略决策原因。
- 原始位置和最终位置。
- importer 列表。
- imported modules 列表。
- 跨分包引用和缺失目标。
- 在 `raw/core/final` 中的状态变化。

## 8. MCP Server 规格

### 8.1 工具与资源边界

MCP 原语按职责划分：

- **Tool**：执行查询、比较或生成分析结果。
- **Resource**：只读暴露报告和图数据。
- **Prompt**：引导 AI 进行分包优化诊断。

### 8.2 首期 Tools

#### `inspect_dependency_graph`

根据模块 ID、阶段和筛选条件查询依赖关系。

请求参数：

```ts
{
  reportDir?: string
  stage: 'raw' | 'core' | 'final'
  moduleId?: string
  packageName?: string
  subpackage?: string
  referenceType?: string
  depth?: number
}
```

返回：

- 匹配节点。
- importer 和 imported modules。
- 节点归属、Chunk、策略名。
- 相关诊断。

#### `compare_optimization_stages`

比较两个或三个阶段的优化结果。

请求参数：

```ts
{
  reportDir?: string
  from: 'raw' | 'core' | 'final'
  to: 'raw' | 'core' | 'final'
  scope?: 'all' | 'main' | 'subpackage' | 'node_modules'
}
```

返回：

- 指标差异。
- moved、removed、added、duplicated 节点。
- 诊断数量和明细。
- 需要人工确认的策略回退。

#### `find_cross_subpackage_references`

查询跨分包同步引用和缺失相对引用。

返回：

- 来源模块。
- 目标模块。
- 来源分包和目标分包。
- 引用类型。
- 是否属于规范允许范围。
- 修复建议，但不直接修改业务代码。

#### `get_strategy_decisions`

查询 Node Modules 策略命中、回退和最终分包归属。

请求参数：

```ts
{
  reportDir?: string
  strategyName?: string
  group?: string
  packageName?: string
  result?: 'moved' | 'fallback' | 'default'
}
```

### 8.3 Resources

建议提供：

```text
optimizer://reports/{buildId}/raw
optimizer://reports/{buildId}/core
optimizer://reports/{buildId}/final
optimizer://reports/{buildId}/decisions
optimizer://reports/{buildId}/summary
```

Resource 默认只读，不允许 MCP 客户端修改构建报告或产物。

### 8.4 Prompt

首期可提供一个诊断 Prompt：

```text
diagnose_subpackage_optimization
```

Prompt 引导 AI 按以下顺序分析：

1. 先查看最终产物是否存在缺失引用。
2. 再查看跨分包同步引用。
3. 再查看主包重复依赖和策略回退。
4. 最后结合 raw/core/final 差异给出建议。

## 9. 安全与运行约束

- 默认只允许读取指定报告目录。
- 禁止 Tool 通过用户输入执行任意 Shell 命令。
- `reportDir` 必须经过路径规范化，并限制在允许的工作区或显式配置目录下。
- 报告文件大小和节点数量需要设置上限，避免一次请求耗尽内存。
- MCP Tool 失败时返回结构化错误并设置 `isError: true`，不能让 Server 进程崩溃。
- 所有文件读取使用超时或大小限制策略。
- 默认不上传源码、构建产物和依赖图到远端服务。
- 如果未来提供 HTTP MCP Server，必须增加 Origin 校验、鉴权和请求体大小限制。

## 10. 性能要求

首期目标：

- `2000` 个节点、`6000` 条边以内，页面可以加载并完成筛选。
- 首次报告解析不阻塞页面主线程。
- 默认使用聚合视图，不直接绘制完整 raw 图。
- 节点搜索响应时间目标不超过 `100 ms`。
- 筛选后图布局更新时间目标不超过 `500 ms`。
- Canvas 页面支持缩放、平移和节点选中。
- Worker 失败时回退到主线程计算，并显示降级提示。

## 11. 可观测性

可视化工具需要提供：

- 当前报告目录和报告生成时间。
- 当前阶段、节点数、边数和过滤结果数。
- Worker 处理耗时。
- 布局耗时。
- Canvas 绘制耗时（开发模式）。
- 报告文件缺失、Schema 不兼容和解析失败原因。

日志默认保持安静，详细日志通过 `verbose` 或开发模式打开。可视化页面日志不能污染 `npm run build:mp-weixin` 的日志。

## 12. 测试要求

### 12.1 核心逻辑测试

- 报告目录加载和缺失文件处理。
- 旧 `reports.graph` 兼容转换。
- `raw/core/final` 指标计算。
- 节点、边和位置变化分类。
- 分包、包名、引用类型和状态过滤。
- importer / imported modules 查询。
- 跨分包引用诊断查询。
- 策略命中和回退查询。

### 12.2 页面测试

- 阶段切换。
- 搜索和筛选条件组合。
- 节点选中后详情面板更新。
- 空数据、缺失报告和 Schema 错误提示。
- 聚合节点展开和收起。
- 对比面板指标渲染。

### 12.3 MCP 集成测试

- 使用 MCP SDK 的内存传输测试工具注册。
- 验证每个 Tool 的输入 Schema。
- 验证成功返回结构化 JSON 和可读文本。
- 验证报告不存在、参数非法和解析失败时的 `isError`。
- 验证 Resource URI 能读取对应阶段报告。
- 使用 MCP Inspector 做一次手工联调。

### 12.4 回归验证

可视化工具变更后必须执行：

```bash
npm -C plugins/vite-wechat-optimizer run test -- --run
npm run build:mp-weixin
```

不得使用 `npm run build:mp-weixin:pure` 代替完整验证。可视化工具不应修改微信小程序构建产物。

## 13. 验收标准

### 首期可视化验收

- [ ] 能读取当前插件生成的 `raw/core/final` 报告。
- [ ] 能在页面切换三个阶段。
- [ ] 能按主包、分包、npm 包和引用类型筛选。
- [ ] 能搜索模块并高亮一跳依赖关系。
- [ ] 能查看节点详情和策略归属。
- [ ] 能显示优化前后指标和差异列表。
- [ ] 能显示跨分包引用、缺失引用和策略回退诊断。
- [ ] `2000` 节点规模下页面不因同步解析而冻结。

### MCP Server 验收

- [ ] MCP Server 可以通过 `stdio` 启动。
- [ ] 至少注册 4 个查询 Tool。
- [ ] 至少注册 4 个只读 Resource。
- [ ] Tool 参数具有完整 Schema 和描述。
- [ ] Tool 返回结构化 JSON，同时提供可读文本摘要。
- [ ] 非法路径、缺失文件和解析错误均可控返回。
- [ ] MCP Server 不修改构建源文件和构建产物。
- [ ] 能使用 MCP Inspector 完成手工调用验证。

## 14. 分阶段实施

### 阶段 1：数据核心

- 抽离或复用插件现有图数据类型。
- 实现报告加载、兼容转换、索引和差异计算。
- 补充单元测试。

### 阶段 2：Vue 3 可视化页面

- 创建独立 Vite + Vue 3 工具。
- 实现阶段切换、筛选、搜索、Canvas 图和详情面板。
- 接入现有三阶段报告。

### 阶段 3：Bun 报告服务

- 增加报告目录参数。
- 使用 Bun 提供静态页面和 JSON。
- 增加构建完成后的统一输出和打开方式。

### 阶段 4：MCP Server

- 使用 TypeScript MCP SDK 注册 Tools、Resources 和 Prompt。
- 增加路径限制、错误处理和集成测试。
- 使用 MCP Inspector 验证协议行为。

### 阶段 5：可选 MCP App

- 将 Vue 3 页面作为 MCP App UI 资源暴露。
- 通过 App Bridge 接收 Tool 结果和用户交互。
- 根据目标客户端支持情况进行兼容降级。

## 15. 关键决策

1. **前端选 Vue 3，不选 React。** 当前工程 Vue 生态和团队经验更匹配；React 保留为未来替代渲染壳的可行方案。
2. **MCP Server 不依赖前端框架。** MCP 能力放在独立 TypeScript/Bun 包中。
3. **不使用 Next.js。** 当前是本地/构建报告工具，不需要 SSR、SEO、登录和数据库。
4. **可视化与微信构建隔离。** 不修改 `build:mp-weixin` 流程，不把前端依赖打入小程序包。
5. **先 Canvas，后 WebGL。** 当前规模使用 Canvas 足够；数据核心不绑定具体图形库。
6. **先静态报告，后 MCP App。** 先保证本地报告分析稳定，再增加宿主内嵌 UI。

## 16. 待确认事项

- [ ] 可视化工具目录最终放在仓库根目录 `visualizer/`，还是插件目录下的 `plugins/vite-wechat-optimizer/visualizer/`。
- [ ] MCP Server 首期是否只支持本地 `stdio`，还是同时支持 Streamable HTTP。
- [ ] 是否需要在构建完成后自动启动或自动打开可视化页面。
- [ ] 是否需要把分包文件体积报告作为插件新的标准输出。
- [ ] 目标 MCP 客户端是否支持 MCP Apps 内嵌页面。
