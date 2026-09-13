# Sigma Graph 微框架 PRD 与技术方案

**版本：** v1.0
**状态：** 待评审
**日期：** 2026-09-13
**适用工程：** `wechat-optimizer-inspector-web`、DSH Harness

## 1. 背景与目标

当前 Inspector 使用 `vis-network` 承载节点图、关系高亮和边流动动画。随着 DSH 接入和多次构建对比需求增加，需要一个独立、可复用、与前端框架解耦的图渲染微框架。

目标：

- 使用 `sigma.js + graphology` 支持数千至数万节点的浏览器渲染。
- 核心能力不依赖 Vue、React、Harness、Node.js、Bridge 或 MCP。
- 以类对象和抽象类描述底层概念，功能通过插件/中间件扩展。
- 支持一个页面内多个构建、多图实例和构建差异对比。
- 保留现有前台节点、背景节点/连线虚化和“海草”边流动动画。
- 通过 Harness 适配层消费 DSH `render-graph-descriptor`，并支持分页与节点追踪。
- 图运行时动态加载，不增加首页首屏负担。

非目标：

- 第一阶段不直接替换现有 `PhysicsGraph`。
- 核心不读取文件、不执行构建、不处理授权、不调用 MCP。
- 不在模型上下文中传递全量图谱。

## 2. 用户场景

### 2.1 单次构建查看

用户选择某次构建，按 `source / bundle / artifact` 查看依赖图，搜索节点并追踪上下游关系。

### 2.2 多次构建对比

用户选择 baseline 和 comparison 两个 `runId`，在双栏或差异视图中比较包体积、节点、连线、分包归属和 unresolved 原因。

### 2.3 节点聚焦

用户点击一个节点后，当前节点和直接关联节点保持清晰，其他节点和连线降低透明度并隐藏标签；前台关联边显示流动动画。

### 2.4 Harness 分析

Harness 通过 DSH 工具加载受限图描述，点击节点后请求 `trace`、源码定位和诊断，不直接访问宿主工程。

## 3. 总体架构

```text
DSH render-graph-descriptor
        |
        v
HarnessGraphAdapter ---- GraphWorkspace
                              |
                  +-----------+-----------+
                  |                       |
            GraphInstance            GraphInstance
             baseline                 comparison
                  |                       |
          PluginContainer          PluginContainer
                  |                       |
             GraphEngine             GraphEngine
                  |                       |
          GraphModel + Renderer   GraphModel + Renderer
                  |                       |
             Graphology + Sigma WebGL
```

### 3.1 分层职责

| 层 | 职责 | 禁止事项 |
|---|---|---|
| `GraphWorkspace` | 管理同一页面的多个实例、实例间比较和生命周期 | 不直接绘制节点 |
| `GraphInstance` | 隔离一个 run 的数据、视口、选择、插件和渲染器 | 不读取其他实例私有状态 |
| `GraphEngine` | 编排模型、渲染器、事件和插件钩子 | 不包含业务特效 |
| `GraphModel` | 节点、边、索引、过滤和 Graphology 映射 | 不依赖前端框架 |
| `GraphRenderer` | Sigma 挂载、绘制、镜头和 WebGL 销毁 | 不执行数据请求 |
| `GraphPlugin` | 添加布局、交互、动画和视觉效果 | 不直接耦合页面组件 |
| `HarnessAdapter` | DSH 工具调用、分页、错误和状态转换 | 不绕过 DSH 读取文件 |
| `HarnessPanel` | 页面布局、工具栏、加载态和详情面板 | 不承载底层渲染逻辑 |

## 4. 面向对象内核

### 4.1 抽象类

```ts
abstract class AbstractGraphModel {
  abstract setData(data: GraphDescriptor): void
  abstract getNode(id: string): GraphNode | undefined
  abstract neighbors(id: string, depth?: number): readonly string[]
  abstract filter(filter: GraphFilter): void
  abstract clear(): void
}

abstract class AbstractGraphRenderer {
  abstract mount(container: HTMLElement): void
  abstract render(model: AbstractGraphModel): void
  abstract focus(nodeId: string): void
  abstract resize(): void
  abstract destroy(): void
}

abstract class GraphPlugin {
  abstract readonly name: string
  readonly enforce?: 'pre' | 'normal' | 'post'
  apply(context: GraphPluginContext): void | Promise<void> {}
  configResolved?(options: ResolvedGraphOptions): void | Promise<void>
  beforeData?(context: DataContext): void | Promise<void>
  transformData?(data: GraphDescriptor): GraphDescriptor | Promise<GraphDescriptor>
  afterData?(context: DataContext): void | Promise<void>
  beforeRender?(frame: GraphRenderFrame): void
  render?(frame: GraphRenderFrame): void
  afterRender?(frame: GraphRenderFrame): void
  destroy?(): void | Promise<void>
}
```

### 4.2 引擎和工作区

```ts
class GraphEngine {
  use(plugin: GraphPlugin): this
  addPlugin(plugin: GraphPlugin): void
  removePlugin(name: string): void
  configure(options: GraphOptions): Promise<void>
  setData(data: GraphDescriptor): Promise<void>
  selectNode(nodeId?: string): void
  focusNode(nodeId: string): void
  setFilter(filter: GraphFilter): void
  destroy(): Promise<void>
}

class GraphWorkspace {
  createInstance(options: GraphInstanceOptions): GraphInstance
  getInstance(id: string): GraphInstance | undefined
  removeInstance(id: string): Promise<void>
  compare(leftId: string, rightId: string): GraphDiff
  destroy(): Promise<void>
}
```

内核不使用全局单例。每个 `GraphInstance` 独立持有：

- `runId`、`graphRef`、`fingerprint`
- Graphology 图和索引
- Sigma renderer 和 camera
- 插件容器
- 过滤器、选择状态和动画帧
- 加载、错误和销毁状态

## 5. 生命周期与插件机制

生命周期顺序：

```text
create
  -> install
  -> configure
  -> beforeData
  -> transformData
  -> afterData
  -> beforeRender
  -> render
  -> afterRender
  -> interaction events
  -> destroy
```

事件总线提供：

```text
nodeClick
nodeHover
selectionChange
viewportChange
dataUpdated
renderError
pluginError
```

插件要求：

- 按 `pre / normal / post` 稳定排序。
- 配置可序列化、可校验、可查询和可卸载。
- 插件异常转换为 `pluginError`，不应摧毁核心引擎。
- `destroy` 幂等，重复销毁不得抛错。
- 插件只能通过 `GraphPluginContext`、事件和只读 Workspace API 协作。

首批插件：

| 插件 | 职责 |
|---|---|
| `SigmaRendererPlugin` | Graphology 到 Sigma 的 WebGL 渲染 |
| `FocusFadePlugin` | 前台清晰、背景节点和连线虚化 |
| `EdgeFlowPlugin` | 迁移原有海草边流动动画 |
| `UnresolvedNodePlugin` | unresolved 节点颜色、图标和详情提示 |
| `FilterPlugin` | 图层、分包、包名、关系类型过滤 |
| `LayoutPlugin` | 初始布局和增量布局 |
| `HarnessGraphPlugin` | DSH descriptor、分页和面板事件接入 |

## 6. 图形与动画表现

### 6.1 前后台层次

聚焦模式下：

- 当前节点、邻居节点和关联边清晰显示。
- 背景节点降低透明度、饱和度和尺寸。
- 背景边降低透明度，不播放动画。
- 默认隐藏背景标签。
- 无选中节点时恢复全图样式。

使用 Sigma reducer 和前台邻居索引实现，不使用整画布 CSS `blur`。

### 6.2 海草动画

`EdgeFlowPlugin` 负责原有边流动动画：

```ts
edgeFlow({
  mode: 'focus' | 'all',
  speed: number,
  count: number,
  reduceMotion: boolean,
})
```

普通边由 Sigma 渲染，流动边使用独立 edge program 或动画 overlay。`reduceMotion` 或系统减少动态效果设置启用时，退化为静态高亮。

## 7. 多实例与多构建

页面级对象为 `GraphWorkspace`，不能用一个实例反复覆盖数据：

```ts
const workspace = new GraphWorkspace({ container })
const baseline = workspace.createInstance({ id: 'baseline', runId: 'run-a' })
const comparison = workspace.createInstance({ id: 'comparison', runId: 'run-b' })
```

支持三种模式：

- 单构建：查看一个 run 的不同图层。
- 双栏对比：baseline 和 comparison 各自拥有独立图实例，可选同步视口。
- 差异合并：通过 `GraphDiff` 标记 `added / removed / changed / unchanged`。

实例间只允许通过只读 `WorkspaceContext` 比较，不共享私有 Graphology、camera、插件状态或动画帧。

## 8. DSH 与 Harness 接入

`HarnessGraphAdapter` 只接收：

```ts
interface GraphDescriptor {
  graphRef: string
  fingerprint: string
  nodes: readonly GraphNode[]
  edges: readonly GraphEdge[]
  totalNodes: number
  totalRelations: number
  truncated: boolean
  continuationToken?: string
  diagnostics: readonly string[]
}
```

适配层职责：

- 调用 `render-graph-descriptor` 获取首批数据。
- 将 continuation token 映射为加载更多。
- 按 `runId` 隔离不同构建。
- 将 `unresolvedReason`、`unresolvedMessage` 映射到节点详情。
- 点击节点后调用 `trace` 和源码定位。
- 将工具错误映射为面板错误态。

核心微框架不感知 DSH 协议；未来其他数据源只需新增 Adapter。

## 9. 性能、安全与兼容性

- Sigma/Graphology 通过动态 import 加载。
- 图渲染代码不得进入首页首屏 bundle。
- 默认限制节点和边数量，超过限制必须分页或视口裁剪。
- 边端点不存在时丢弃并产生结构化诊断。
- WebGL 不可用时触发 `renderError`，页面显示明确降级信息。
- 目标：7,000 节点首次可交互时间、内存和缩放帧率与现有实现对比记录。
- `vis-network` 保留为回退和行为基线，Sigma 通过真实宿主项目验收后再移除。
- 核心不读取文件系统、不执行命令、不访问 Token 或授权信息。

## 10. Ticket 与验收

### P0：内核和插件运行时

| Ticket | 交付物 | 验收 |
|---|---|---|
| `SIGMA-P0-01` | Descriptor、GraphNode/Edge、GraphModel 抽象类 | 无效边可诊断，Graphology 模型可独立测试 |
| `SIGMA-P0-02` | GraphPlugin、Context、生命周期和异常隔离 | 插件可安装、排序、卸载，异常不破坏引擎 |
| `SIGMA-P0-03` | GraphEngine、GraphInstance、GraphWorkspace | 同页两个 run 互不污染，销毁资源完整 |
| `SIGMA-P0-04` | SigmaRendererPlugin 和浏览器适配 | 原生 HTML 可挂载、更新、缩放、选择、销毁 |

### P1：效果和数据适配

| Ticket | 交付物 | 验收 |
|---|---|---|
| `SIGMA-P1-01` | FocusFadePlugin | 前台清晰、背景节点/边虚化，选择切换无全图重建 |
| `SIGMA-P1-02` | EdgeFlowPlugin | 海草动画、focus/all、reduceMotion 正常 |
| `SIGMA-P1-03` | UnresolvedNodePlugin、FilterPlugin | unresolved 原因可见，过滤结果稳定 |
| `SIGMA-P1-04` | HarnessGraphAdapter | DSH descriptor、分页、trace 和错误态接通 |

### P2：Harness 面板和替换评估

| Ticket | 交付物 | 验收 |
|---|---|---|
| `SIGMA-P2-01` | Harness Graph Panel | 可展示单构建、双栏和差异图 |
| `SIGMA-P2-02` | 多 run 对比 | 选择两个历史 run，差异节点/边和包体积一致 |
| `SIGMA-P2-03` | 动态加载、降级和性能采样 | 不增加首页首屏，7,000 节点可交互 |
| `SIGMA-P2-04` | vis-network 对照报告 | 功能、动画、性能和包体积达标后才移除旧依赖 |

## 11. 测试与验收证据

只保留高价值用例：

- Model：节点/边规范化、端点校验、邻居查询、过滤。
- Plugin：生命周期顺序、插件排序、异常隔离、重复销毁。
- Instance：多 run 状态隔离、实例删除、差异计算。
- Adapter：descriptor 转换、分页、unresolved 字段保留、工具错误映射。
- Browser：原生 HTML 挂载、节点交互、WebGL 降级、resize 和 destroy。
- Harness：单构建、双栏对比、差异视图、DSH 工具真实返回数据。
- Performance：7,000 节点、首屏 bundle、首次可交互时间和内存记录。

静态测试、构建产物分析和浏览器真实回归分别记录，不互相替代。

## 12. 迁移策略

1. 先实现微框架和 Sigma 对照页面，不修改现有 `PhysicsGraph`。
2. 将现有 GraphDescriptor 转换为统一模型。
3. 迁移聚焦虚化、unresolved 表现和海草动画。
4. 在 Harness 接入单构建和多 run 页面。
5. 用同一数据集比较 vis-network 与 Sigma 的行为和性能。
6. 通过验收后移除 `vis-network`；未达标则保留回退适配器。
