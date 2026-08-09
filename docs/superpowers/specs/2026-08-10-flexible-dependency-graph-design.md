# Flexible Dependency Graph 设计规格

**日期：** 2026-08-10

**状态：** 已完成交互评审，待实现计划

**范围：** `@zero/uniapp-optimizer-inspector-web` 的 Graph 分析页与 Graph 页面配置

## 1. 背景与目标

当前 `DependencyGraph.tsx` 使用固定三列 SVG 坐标布局，节点是 `190 × 52` 的信息卡片。缩放仅改变 SVG 尺寸，不支持画布平移、自由拖拽、物理排布或结构化 Tooltip。这种实现在稍复杂的依赖图中显得僵硬，也很快失去可读性。

本设计要将 Graph 转换为与 Vue DevTools 感受一致的柔性依赖图：

- 使用力导向物理布局，节点在加载、拖拽和筛选时自然摆动，然后阻尼稳定。
- 节点保持轻量原型，画布不堆叠卡片信息。
- 悬停 Tooltip 展示关键摘要，点击后在右侧展示完整详情。
- 右侧面板的数据层级高于 Graph 当前视口，完整关系不受画布聚合或节点上限影响。
- 用流光表达依赖流入和流出方向，默认开启且可配置。
- 将简单的 Graph 页面配置弹窗纳入本期。

## 2. 候选方案记录

本节保留头脑风暴中的三种方案，避免后续维护者重复评估已知取舍。

### 2.1 `vis-network` + Vue TSX 外壳（采用）

Vue DevTools 当前同样使用 `vis-network` 和 `forceAtlas2Based` 解算器。选择同一图引擎能获得最接近的物理手感，并直接获得 Canvas 渲染、拖拽、缩放、稳定计算和数据集增量更新能力。自定义 Tooltip、节点绘制、流光和右侧详情由 Vue TSX 与 Canvas 绘制钩子补充。

代价是节点不是 DOM，Tooltip 需要通过 Canvas/DOM 坐标转换定位，SVG 导出也需要从语义数据和稳定坐标重建。

### 2.2 `d3-force` + SVG

视觉、Tooltip 和 SVG 导出的可控性最高，也更容易沿用现有 SVG 结构。但需要自行组合缩放、拖拽、碰撞、稳定状态和大图性能策略，动效只能接近 Vue DevTools，不能保证一致。

### 2.3 自定义 Canvas 物理图

性能与绘制自由度最高，但要自行实现物理引擎、节点命中检测、无障碍交互、导出和性能调优。对当前 50–200 节点的目标规模投入过大，不采用。

## 3. 架构与责任边界

### 3.1 `GraphDataAdapter`

将 before / plan / after 阶段报告、策略决策、诊断和源码映射转换为稳定的语义节点与边。它负责来源分类、文件类型、状态 Tag、节点大小和边方向，不负责 Canvas 和 Vue UI。

### 3.2 `PhysicsGraph`

Vue TSX 组件，拥有 `vis-network` 的 `Network` 和 `DataSet` 生命周期。它负责物理布局、画布平移缩放、节点拖拽、画布事件、自定义节点绘制和流光绘制。组件卸载时必须销毁 `Network`、取消动画帧并解绑事件。

### 3.3 `GraphTooltip`

单一 Vue DOM 浮层，通过 `vis-network` 的 Canvas/DOM 坐标转换跟随悬停节点。它不为每个节点创建 DOM，也不承载完整详情。

### 3.4 `GraphSelectionPanel`

右侧固定检查面板。它从完整报告和索引中读取数据，不依赖 Graph 当前可见子集。它展示完整路径、全部 Tag、策略决策、引用关系、被引用关系、查看源码和聚焦操作。

### 3.5 `GraphFocusController`

管理固定选择、关系定位、显式聚焦和当前可见节点集合。这些状态不可复用同一个 `selectedNodeId`，否则定位会意外替换右侧上下文。

### 3.6 `GraphSettingsModal`

Graph 页面工具栏的“页面配置”入口打开居中弹窗。弹窗使用 Vue TSX，最大宽度 `640px`，配置草稿与已保存配置分离。它与项目级 `/settings` 插件全局设置路由完全分离。

## 4. 数据流与状态

页面保留完整 Graph 数据，`PhysicsGraph` 仅接收当前可见子集。状态定义如下：

- `pinnedNodeId`：右侧固定检查节点，画布使用绿色选中样式。
- `locatedNodeId`：关系行定位的节点，画布使用金色脉冲样式。
- `focusedNodeId`：显式聚焦的邻域中心。
- `hoveredNodeId`：当前 Tooltip 节点。
- `visibleNodeIds`：当前交给图引擎渲染的节点集合。

主要流程：

1. Bridge 报告更新后，适配器生成完整语义节点、边和索引。
2. 可见性策略按分包、查询、聚合簇、显式聚焦和节点上限产生 `visibleNodeIds`。
3. `PhysicsGraph` 通过 `DataSet` 增量同步可见子集，仅对必要变更重新稳定。
4. 点击 Graph 节点仅更新 `pinnedNodeId`，高亮它的一跳关系并更新右侧详情。
5. 点击关系行的“定位”后，保留 `pinnedNodeId`，必要时临时展开目标节点与直接连线，然后平滑居中并设置 `locatedNodeId`。
6. 只有点击“聚焦此节点”才更新 `focusedNodeId`、收缩邻域并重新布局。

## 5. 节点视觉系统

### 5.1 画布节点

节点统一为轻量圆形原型，不在画布常驻显示 Tag。节点使用双层编码：

- 外圈表示来源：Source 蓝、NPM 红、Chunk 紫、Virtual 灰、Asset 橙、Unresolved 灰色虚线。
- 圆心图标表示文件类型：Vue、TS、JS、JSON、CSS、WXML/HTML、WXSS、图片、字体和 Other。
- 右侧固定节点使用绿色加强样式。
- 关系定位目标使用金色脉冲，默认核心色 `#F6C453`、辉光色 `#D99A2B`。

### 5.2 Tooltip

悬停时显示短路径、文件类型、归属分包、入边/出边数量、当前策略状态与关键 Tag。Tooltip 中的 Tag 优先显示来源与最高优先级状态；全部 Tag 在右侧面板展示。

### 5.3 Tag 模型

来源 Tag：`SOURCE`、`NPM`、`CHUNK`、`VIRTUAL`、`ASSET`、`UNRESOLVED`。

状态 Tag：`MOVED`、`CONFLICT`、`ENTRY`、`DUPLICATE`、`RETAINED`、`SKIPPED`。

`MOVED` 必须通过 before / after 报告与源码映射桥建立稳定对应后判定。无法可靠对应时不标记 `MOVED`，不使用路径猜测制造误报。

## 6. 连线与方向动画

所有边保留静态箭头。开启流光时：

- 流入固定节点的边使用蓝色流光，流动方向为引用方到当前节点。
- 从固定节点流出的边使用绿色流光，流动方向为当前节点到依赖节点。
- 当前定位关系叠加金色流光。

流光由 Canvas 绘制钩子和单一 `requestAnimationFrame` 循环实现。当 `edgeFlowEnabled` 为 `false`、页面不可见或需要减少动画时，循环必须停止。

默认仅固定节点的一跳关系流动，用户可切换为全部可见连线流动。

## 7. 右侧详情与关系定位

右侧面板保留并扩展现有能力：

- 节点完整路径、阶段、归属、npm 包和入边/出边计数。
- 全部来源 Tag 和状态 Tag。
- 策略决策、目标、原因和匹配范围。
- “查看源码”与“聚焦此节点”并列为独立操作。
- “被引用关系”和“引用关系”继续分组展示，中间使用虚线分隔。
- 每条关系行右侧增加“定位”按钮。

“定位”按钮使用完整关系索引。如果目标不在当前可见集合，Graph 临时加入目标和它与固定节点之间的直接边，然后平滑居中。定位不替换右侧固定节点；用户必须直接点击目标节点才切换右侧详情。

“查看源码”继续调用现有受控源码弹窗。源码映射失败时仍打开紧凑弹窗，显示无法解析的具体原因。

## 8. Graph 页面配置

### 8.1 配置模型

```ts
interface GraphPreferences {
  version: 1
  maxVisibleNodes: number
  labelVisibility: 'selected-hover' | 'always' | 'never'
  physicsPreset: 'vue-devtools' | 'soft' | 'compact'
  animation: {
    edgeFlowEnabled: boolean
    edgeFlowMode: 'focus' | 'all'
    reduceMotion: boolean
  }
  palette: {
    source: string
    npm: string
    chunk: string
    virtual: string
    asset: string
    unresolved: string
    pinned: string
    locatedCore: string
    locatedGlow: string
  }
}
```

默认值：

- `maxVisibleNodes: 160`
- `labelVisibility: 'selected-hover'`
- `physicsPreset: 'vue-devtools'`
- `animation.edgeFlowEnabled: true`
- `animation.edgeFlowMode: 'focus'`
- `animation.reduceMotion: false`
- `locatedCore: '#F6C453'`
- `locatedGlow: '#D99A2B'`

`maxVisibleNodes` 只接受 `20–500` 的整数。设置超过 `200` 时，弹窗显示性能警告，但允许用户保存并展示更多节点。

配置使用带版本的 `localStorage` 记录保存，并按 Bridge 提供的不透明项目 ID 隔离。发现无效字段或不兼容版本时，按字段合并默认值；无法迁移时整体回退默认。这些偏好不写入 `inspector.overrides.json`。

### 8.2 配置弹窗

Graph 页面工具栏显示“页面配置”入口。点击后弹出居中配置弹窗，最大宽度 `640px`，并保留完整上下内边距。

弹窗包含三个 Tabs：

- **图谱：** 最大可见节点、节点文字标签规则、物理强度。
- **动画：** 依赖连线流光开关、流光范围、减少动画。
- **外观：** 节点来源调色板、固定节点和金色定位效果。

弹窗使用草稿状态：修改和恢复默认仅更改草稿，点击“保存配置”后才写入并应用，点击“取消”则放弃草稿。

底部使用“恢复默认”分裂按钮：

- 主按钮恢复当前 Tab 默认值。
- 箭头菜单可选“恢复当前 Tab”或“恢复全部配置”。
- 恢复全部配置必须二次确认。

`prefers-reduced-motion` 是强制的运行时降级：它会停止物理过渡和流光，但不覆盖用户已保存的配置值。

## 9. 物理布局与性能

`vue-devtools` 预设以 Vue DevTools 当前参数为基线：

- `solver: 'forceAtlas2Based'`
- `maxVelocity: 146`
- `timestep: 0.35`
- `stabilization.enabled: true`
- `stabilization.iterations: 200`

页面主要针对 50–200 个同时可见节点设计。超出默认限制时使用聚合簇和显式展开，不默认将全量节点送入物理引擎。节点上限已可在本期配置弹窗中调整到 500；超过 200 属于用户显式选择的高负载模式。

稳定完成后物理计算自动停止。仅在拖拽、展开、定位、聚焦或数据变化时重新运行。“全部流动”在大量边场景下可降低动画帧率，但不降低交互响应优先级。

## 10. 导出、异常与降级

### 10.1 导出

- PNG 直接从 `vis-network` Canvas 生成。
- SVG 导出使用语义 Graph 和 `network.getPositions()` 返回的稳定坐标重建静态快照。
- 导出不包含 Tooltip、脉冲或流光动画，但保留节点编码、边颜色和箭头。

### 10.2 异常和降级

- 节点分类失败时使用 `UNRESOLVED` 虚线外圈，不阻止 Graph 渲染。
- 源码映射失败时使用现有紧凑弹窗展示原因。
- 定位目标在当前阶段不存在时，保留右侧固定上下文并显示非阻塞提示。
- Canvas 导出或全屏能力不可用时，禁用对应操作并显示原因。
- 配置损坏或无法迁移时回退默认配置，不清除其他 Inspector 数据。

## 11. 测试策略

### 11.1 单元测试

- 来源分类、文件类型、Tag 优先级和 `MOVED` 映射。
- 完整关系索引不受 `visibleNodeIds` 影响。
- 固定选择、定位目标、显式聚焦状态互不覆盖。
- 配置解析、版本迁移、当前 Tab 恢复、全部页面配置恢复、取消与保存。

### 11.2 组件与集成测试

- Tooltip 内容、位置转换与移出关闭。
- 节点点击打开右侧详情，关系定位不替换固定上下文。
- “查看源码”、“聚焦此节点”和“定位”的独立事件。
- 流光默认开启、焦点/全部切换、手动关闭和减少动画。
- `Network` 销毁、事件解绑、动画帧取消和报告增量刷新。
- 配置弹窗 Tabs、草稿、分裂恢复按钮和全部页面配置恢复二次确认。

### 11.3 性能与可访问性

- 160 与 200 节点的稳定、拖拽、定位和全部流动场景。
- 键盘可打开和关闭配置弹窗，Tab 顺序、焦点圈和焦点恢复正确。
- `prefers-reduced-motion` 下无流光和物理过渡，静态箭头和状态色仍可理解。
- 节点颜色不是唯一编码：圆心图标、外圈样式和 Tooltip 文字同时提供语义。

## 12. 验收标准

1. Graph 使用 `vis-network` 力导向布局，物理感受与 Vue DevTools 基线一致，并在稳定后停止计算。
2. 画布节点使用来源外圈和文件类型图标，不常驻显示 Tag 卡片。
3. Tooltip 展示关键摘要和 Tag，点击后右侧显示全部详情与 Tag。
4. 右侧引用/被引用关系来自完整报告，每行均有“定位”，且定位不替换右侧固定节点。
5. “查看源码”保留并与“聚焦此节点”分离。
6. 边流光正确表达流入/流出方向，默认开启焦点模式，可切换全部模式或关闭。
7. 定位目标使用可配置的金色脉冲和金色关系流光。
8. Graph 工具栏的页面配置打开居中、不超过 `640px` 的 Tabs 配置弹窗，并支持当前 Tab/全部页面配置恢复。
9. PNG 和 SVG 导出能力保留。
10. 现有概览页、源码授权流程、策略决策和右侧关系分组不回归。

## 13. 非目标

- 不替换 Bridge 报告协议或 MCP 资源格式。
- 不实现无上限节点的全量物理渲染。
- 不在 Graph Canvas 中复制右侧完整详情。
- 不让所有节点在无交互时永久循环摇曳。
- 不将三种候选实现的大段说明写入生产代码注释；本文档是方案决策记录。
