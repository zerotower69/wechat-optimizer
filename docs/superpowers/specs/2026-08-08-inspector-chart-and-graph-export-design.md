# `@zero/wechat-optimizer-inspector` 图表与依赖图导出规格

## 1. 目标

为 `@zero/wechat-optimizer-inspector` 增加专业的包体积分析视图，同时保持依赖图的独立交互能力。

本次设计解决以下问题：

- 主包和所有分包的优化前后体积需要可比较。
- 柱条必须显示精确体积，而不是只能通过长度估算。
- 体积阈值、优化收益和体积增加需要有一致的颜色语义。
- 环形图需要有入场动画和 hover 反馈。
- 依赖图不能因为增加图表而丢失连线、路径动画或全屏观察能力。
- 包体积图、环形图和依赖图需要支持单独导出。

本规格只约束 Inspector，不改变 `@zero/wechat-optimizer` 的构建和分包决策逻辑。

## 1.1 视觉原型附件

本规格对应的离线视觉原型已随文档保存，可直接用浏览器打开：

```text
prototypes/2026-08-08-inspector-visual-concept.html
```

原型展示三栏 Inspector 布局、包体积柱条、占比环形图、完整依赖连线、依赖图全屏模式和独立导出入口。它只用于交互与视觉确认；实际实现仍以本规格中的 Chart.js 与 SVG 模块边界为准。

## 2. 设计边界

### 2.1 Chart.js 负责数据图表

以下视图使用 Chart.js：

1. 主包/分包 Before → After 横向柱状图。
2. 最终产物体积占比环形图。

Chart.js 不使用 `chart.js/auto`。Inspector 只按需注册需要的控制器、元素、坐标轴和交互插件，以便构建工具执行 tree-shaking。Chart.js 官方集成文档支持通过显式注册组件减少最终 bundle 内容：

```ts
import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  DoughnutController,
  Legend,
  LinearScale,
  Tooltip,
} from 'chart.js'

Chart.register(
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  DoughnutController,
  Legend,
  LinearScale,
  Tooltip,
)
```

Chart.js 依赖只属于 `@zero/wechat-optimizer-inspector`，不得进入 `@zero/wechat-optimizer` 插件包，也不得被 uni-app 构建产物引用。

### 2.2 独立依赖图引擎

依赖图继续使用现有的 SVG 图谱渲染能力，不改为 Chart.js：

- 节点、连线、局部路径、策略关系和完整模块名需要自由布局。
- 支持拖拽平移、滚轮缩放、节点选中和全屏画布。
- 支持静态连线与单独的动效层。
- 支持 SVG/PNG 截图，不依赖 Chart.js 的坐标系。

## 3. 页面布局

Inspector 主页面继续采用三栏结构：

```text
┌─────────────────────────────────────────────────────────────┐
│ 顶部工具栏：阶段、分包、Motion、Explore / Compare / Overview │
├──────────────┬───────────────────────────────┬──────────────┤
│ 包/分包树    │ 包体积图 + 环形图              │ 选中详情     │
│              ├───────────────────────────────┤              │
│              │ 局部依赖图                     │              │
├──────────────┴───────────────────────────────┴──────────────┤
│ 报告状态、图例、导出状态                                     │
└─────────────────────────────────────────────────────────────┘
```

图表区和依赖图区职责分离：图表回答“优化后大小如何变化”，依赖图回答“为什么这样归属”。

## 4. 包体积柱状图

### 4.1 数据

每个主包或分包生成一条记录：

```ts
interface PackageSizeComparison {
  packageName: string
  beforeBytes: number
  afterBytes: number
  deltaBytes: number
  beforeState: 'normal' | 'over-limit'
  afterState: 'reduced' | 'unchanged' | 'increased'
}
```

`beforeBytes` 和 `afterBytes` 必须来自报告数据，不允许由前端根据柱条长度反推。

### 4.2 坐标轴

默认显示以下竖向虚线：

```text
0.5 M | 1 M | 1.5 M | 2 M
```

- 单位使用 `M`，tooltip 中同时显示格式化值和原始字节数。
- 默认最大范围为数据最大值与 `2 M` 中较大值再向上取整。
- 数据超过默认范围时，坐标轴自动扩展，不裁剪柱条。
- `2 M` 是统一的视觉警戒线，适用于主包和分包；它不是构建失败条件。

### 4.3 颜色语义

| 数据 | 颜色 | 含义 |
| --- | --- | --- |
| 优化前且不超过 `2 M` | 蓝色 | 正常基线体积 |
| 优化前且超过 `2 M` | 红色 | 超过视觉警戒线 |
| 优化后小于优化前 | 绿色 | 该包体积减少 |
| 优化后大于或等于优化前 | 黄色 | 该包未减少，可能是依赖迁移带来的合理增长 |

颜色不表达构建成败。构建错误、策略冲突和运行时风险继续由右侧详情与问题列表表达。

### 4.4 交互与动效

- 柱条按包顺序依次从零展开。
- 切换 `before / plan / after` 或筛选范围时，柱条重新过渡到目标值。
- hover 柱条时仅放大当前柱条、提高亮度并显示 tooltip，不改变其他柱条布局。
- tooltip 显示：完整包名、阶段、精确体积、字节数、与对比阶段的增减值、颜色规则命中原因。
- `Motion off` 时移除柱条过渡和入场动画，只保留静态柱条与 tooltip。

## 5. 体积占比环形图

### 5.1 数据分组

环形图使用最终产物数据，至少包含：

- 主包。
- 当前选中分包。
- 其他分包。
- 公共运行时或未分类产物。

每个分段显示名称、字节数和占总产物的百分比。

### 5.2 动效

- 初次渲染时各分段按顺序从零展开。
- hover 某一分段时提高亮度并在中心或 tooltip 显示该分段详情。
- 切换分包或阶段时，使用 Chart.js 的数据过渡更新分段，不直接替换画布。
- `Motion off` 时立即显示最终静态分段，不保留旋转或暂停中的动画。

## 6. 依赖图

### 6.1 普通模式

依赖图继续显示当前选中节点的局部依赖路径：

- 静态连线始终可见。
- 当前策略命中的路径使用绿色高亮。
- 动效层使用独立虚线流动，不依赖静态连线。
- 关闭 Motion 时删除流动层，但不得删除静态连线。
- 节点显示完整包名、组件名或模块路径，允许换行，不使用无提示的省略号。

### 6.2 全屏模式

点击 `Fullscreen` 后打开独立全屏画布：

- 隐藏左右侧栏和体积图表。
- 依赖图占满可用视口。
- 支持拖拽平移和滚轮缩放。
- 保留阶段、当前分包、图例和 Motion 状态。
- 点击空白区域或 `Close` 返回普通模式。

全屏模式是视图状态，不重新构建依赖图，也不修改报告数据。

## 7. 导出

### 7.1 独立导出入口

每个分析卡片提供独立 `Export` 控件：

| 视图 | 默认格式 | 其他格式 |
| --- | --- | --- |
| 包体积柱状图 | PNG | SVG |
| 体积占比环形图 | PNG | SVG |
| 普通依赖图 | PNG | SVG、JSON |
| 全屏依赖图 | PNG | SVG、JSON |

两个 Chart.js 图表的导出格式仅为 PNG 和 SVG。默认点击直接导出 PNG，其他格式通过下拉菜单选择。

### 7.2 导出内容

- PNG：导出当前视图，不包含 hover tooltip、浏览器按钮和页面侧栏。
- SVG：图表和依赖图导出为可缩放矢量图；完整名称和图例必须保留。
- JSON：仅供依赖图导出当前视图使用的数据和筛选条件，不重新计算数据；两个 Chart.js 图表不提供 JSON 导出。
- 文件名包含视图、分包名和阶段，例如 `package-size-pages-client-after.png`。

### 7.3 导出状态

导出过程中显示轻量状态提示；失败时提示具体原因，不阻塞页面继续浏览。浏览器不支持某种格式时，回退到 PNG，并在状态栏说明回退原因。

## 8. 加载与性能

- `Explore` 首屏不加载 Chart.js。
- 进入 `Compare`、`Overview` 或首次打开图表区时，动态加载图表模块。
- Chart.js 模块加载失败时，显示原生静态数据表，不影响依赖图浏览。
- 同一个报告生命周期内复用 Chart 实例，更新数据时调用更新接口，不重复创建画布。
- 离开图表视图时销毁实例，避免监听器和 Canvas 长期占用内存。
- 图表组件不写入优化报告，也不改变固定缓存目录 `node_modules/.cache/zero-wechat-optimizer`。

## 9. 模块边界

```text
report.ts
  └─ 提供 before / plan / after 数据与统一 VisualizationModel

chart-data.ts
  └─ 将报告数据转换为柱状图、环形图数据

chart-runtime.ts
  └─ 按需加载并注册 Chart.js 组件，管理实例生命周期

chart-export.ts
  └─ 处理 PNG / SVG / JSON 导出

graph-renderer.ts
  └─ 渲染 SVG 依赖图、全屏、缩放、连线动效

visualize.ts
  └─ 组装页面结构、交互状态和错误回退
```

`chart-runtime.ts` 和 `graph-renderer.ts` 不得互相依赖；图表库升级不能影响依赖图渲染。

## 10. 验证标准

### 功能验证

- 主包和所有分包都显示优化前后精确体积。
- 体积大于 `2 M` 的优化前柱条为红色。
- 优化后减少为绿色，未减少或增加为黄色。
- 四条阈值虚线稳定显示并随坐标轴范围同步移动。
- 柱状图、环形图、普通依赖图和全屏依赖图可分别导出。
- 全屏依赖图中的静态连线始终存在。
- Motion 关闭后，图表和依赖图的动态层都消失，但静态结果保留。

### 兼容性验证

- 无图表数据时显示空状态，不抛出 `undefined` 错误。
- Chart.js 动态加载失败时，依赖图和静态表仍可使用。
- 报告路径、阶段切换和分包筛选不会改变原始报告文件。

### 工程验证

- `pnpm --filter @zero/wechat-optimizer-inspector test`
- `pnpm --filter @zero/wechat-optimizer-inspector build`
- 使用真实 `before / plan / after` 报告启动 `wechat-inspector-legacy run`。
- 在浏览器中验证 Canvas 图表、SVG 依赖图和三种导出结果。

## 11. 非目标

- 不在 `@zero/wechat-optimizer` 中引入 Chart.js。
- 不把 Chart.js 用作通用依赖图引擎。
- 不在本次设计中增加构建后重新分包、修改 `pages.json` 或修改微信小程序产物的逻辑。
- 不承诺导出的 PNG 与浏览器截图在所有字体环境下像素级一致；SVG 和 JSON 是可重复分析的主数据格式。
